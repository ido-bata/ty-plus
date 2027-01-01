import { readFileSync } from "node:fs";
import type {
	CatalogEntry,
	PackageListResponse,
	PackageRecord,
} from "@ty-plus/catalog";
import { createMemoryAssetStore } from "@ty-plus/catalog/adapters/asset-store";
import { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import { SqlPackageRepo } from "@ty-plus/catalog/adapters/package-repo";
import { createInMemoryCatalogDb } from "@ty-plus/catalog/adapters/sqlite";
import { describe, expect, it } from "vitest";
import { createAuthHandler } from "./auth/handler";
import { createMemoryAuthStore } from "./auth/oauth/memory-store";
import {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";
import { createMemoryOfficialCatalog } from "./testkit/official-catalog";

/**
 * Integration tests for external canonical listings, consent records,
 * dispute intake and operator hold/restore (Issue #1188, design #1182).
 * Same harness as handler.test.ts: real handler + node:sqlite running
 * the production migrations + in-memory stores.
 */

const MIGRATION_SQL = [
	"0002_dynamic_catalog.sql",
	"0003_publish_concurrency.sql",
	"0005_listings.sql",
	"0006_work_links.sql",
]
	.map((file) =>
		readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
	)
	.join("\n");

const ORIGIN = "https://publisher.test";
const ADMIN_ID = 999;

interface FakeGitHub {
	userId: number;
	login: string;
}

function makeFetch(github: FakeGitHub): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url;
		const parsed = new URL(url);
		if (
			parsed.origin === "https://github.com" &&
			parsed.pathname === "/login/oauth/access_token"
		) {
			const body = new URLSearchParams(String(init?.body ?? ""));
			return Response.json({ access_token: `tok-${body.get("code")}` });
		}
		if (
			parsed.origin === "https://api.github.com" &&
			parsed.pathname === "/user"
		) {
			return Response.json({ id: github.userId, login: github.login });
		}
		return new Response(`unmocked fetch: ${url}`, { status: 500 });
	}) as typeof fetch;
}

function makeEnv() {
	const { executor } = createInMemoryCatalogDb(MIGRATION_SQL);
	const packages = new SqlPackageRepo(executor);
	const catalog = new SqlCatalogRepo(executor);
	const assets = createMemoryAssetStore();
	const github: FakeGitHub = { userId: 1, login: "user1" };
	const fetchImpl = makeFetch(github);
	const config: PublisherConfig = { githubWebhookSecret: "test-secret" };
	const now = () => new Date("2026-06-01T00:00:00Z");
	const authStore = createMemoryAuthStore();
	const adminGithubUserIds = new Set([ADMIN_ID, 1]);
	const authHandler = createAuthHandler({
		store: authStore,
		oauth: {
			clientId: "cid",
			clientSecret: "csec",
			adminGithubUserIds,
		},
		fetchImpl,
		now,
	});
	const deps: PublisherDeps = {
		packages,
		catalog,
		officialCatalog: createMemoryOfficialCatalog(),
		assets,
		authStore,
		authHandler,
		rolePolicy: { adminGithubUserIds },
		config,
		fetchImpl,
		now,
	};
	return {
		handler: createPublisherHandler(deps),
		github,
		packages,
		catalog,
		adminGithubUserIds,
	};
}

async function login(
	handler: (r: Request) => Promise<Response>,
	github: FakeGitHub,
	userId: number,
	loginName: string,
): Promise<string> {
	github.userId = userId;
	github.login = loginName;
	const start = await handler(
		new Request(`${ORIGIN}/auth/v1/github/start?returnTo=/dashboard`),
	);
	const location = start.headers.get("location") ?? "";
	const state = new URL(location).searchParams.get("state") ?? "";
	const binding = start.headers.getSetCookie()[0]!.split(";")[0]!;
	const callback = await handler(
		new Request(
			`${ORIGIN}/auth/v1/github/callback?code=login-${loginName}&state=${state}`,
			{ headers: { cookie: binding } },
		),
	);
	return (callback.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

function req(
	path: string,
	init: {
		method?: string;
		cookie?: string;
		body?: unknown;
		/** Sets `cf-connecting-ip` for intake rate-limit tests. */
		ip?: string;
	} = {},
): Request {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (init.cookie) {
		headers.cookie = init.cookie;
	}
	if (init.ip) {
		headers["cf-connecting-ip"] = init.ip;
	}
	return new Request(`${ORIGIN}${path}`, {
		method: init.method ?? "GET",
		headers,
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
	});
}

const CANONICAL_URL = "https://example.com/works/my-tool/";

function listingBody(
	contentId: string,
	overrides: Record<string, unknown> = {},
) {
	return {
		contentId,
		version: "1.0.0",
		type: "plugin",
		title: `Listing ${contentId}`,
		description: "An external canonical listing.",
		platforms: ["after-effects"],
		listing: {
			canonicalUrl: CANONICAL_URL,
			relation: "author",
			presenterName: "Presenter",
			originalAuthor: "Original Author",
			purpose: "Extends After Effects.",
			supportedVersions: "AE 2024+",
			targets: [
				{
					label: "Windows",
					url: "https://example.com/works/my-tool/download/win",
					environment: "Windows 10+",
				},
			],
			license: { id: "MIT", appliesToBinary: true },
		},
		...overrides,
	};
}

async function createListing(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	contentId: string,
): Promise<{ packageId: string }> {
	const response = await handler(
		req("/publisher/v1/listings", {
			method: "POST",
			cookie,
			body: listingBody(contentId),
		}),
	);
	expect(response.status).toBe(201);
	return (await response.json()) as { packageId: string };
}

describe("external canonical listings (#1188)", () => {
	it("creates a draft listing and publishes it into the catalog", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const { packageId } = await createListing(env.handler, cookie, "my-tool");

		const publish = await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(200);
		const published = (await publish.json()) as { status: string };
		expect(published.status).toBe("published");

		// Default catalog reads exclude external listings (Issue #1188
		// audience rule): the detail answers the same 404 as unknown
		// content, and search neither lists nor counts the entry.
		const hiddenDetail = await env.handler(req("/catalog/v1/contents/my-tool"));
		expect(hiddenDetail.status).toBe(404);
		const hiddenSearch = await env.handler(
			req("/catalog/v1/contents?q=Listing"),
		);
		expect(hiddenSearch.status).toBe(200);
		const hiddenBody = (await hiddenSearch.json()) as {
			items: unknown[];
			total: number;
		};
		expect(hiddenBody.items).toEqual([]);
		expect(hiddenBody.total).toBe(0);

		// Opted-in reads include the listing with `files: []` + `listing`.
		const detail = await env.handler(
			req("/catalog/v1/contents/my-tool?include=external-listings"),
		);
		expect(detail.status).toBe(200);
		const entry = (await detail.json()) as CatalogEntry;
		expect(entry.files).toEqual([]);
		expect(entry.listing?.relation).toBe("author");
		expect(entry.listing?.canonicalUrl).toBe(
			"https://example.com/works/my-tool",
		);
		expect(entry.listing?.targets[0]?.url).toContain("download/win");

		const optedSearch = await env.handler(
			req("/catalog/v1/contents?q=Listing&include=external-listings"),
		);
		const optedBody = (await optedSearch.json()) as {
			items: { contentId: string }[];
			total: number;
		};
		expect(optedBody.total).toBe(1);
		expect(optedBody.items[0]?.contentId).toBe("my-tool");

		// No hosted bytes: download descriptor and assets answer 404 in
		// both modes.
		for (const suffix of ["", "?include=external-listings"]) {
			const download = await env.handler(
				req(`/catalog/v1/contents/my-tool/download${suffix}`),
			);
			expect(download.status).toBe(404);
		}
		const asset = await env.handler(req("/assets/my-tool/r1/my-tool-r1.zip"));
		expect(asset.status).toBe(404);
	});

	it("dedupes lookups by normalized canonical URL and hides foreign packageIds", async () => {
		const env = makeEnv();
		const cookieA = await login(env.handler, env.github, 1, "user1");
		const cookieB = await login(env.handler, env.github, 2, "user2");
		const { packageId } = await createListing(env.handler, cookieA, "tool-a");

		// Variant spellings of the same URL resolve to one canonical key.
		const lookup = await env.handler(
			req("/publisher/v1/listings/lookup", {
				method: "POST",
				cookie: cookieB,
				body: { url: "https://example.com/works/my-tool#frag" },
			}),
		);
		expect(lookup.status).toBe(200);
		const result = (await lookup.json()) as {
			canonicalUrl: string;
			matches: {
				contentId: string;
				manageable: boolean;
				packageId?: string;
			}[];
		};
		expect(result.canonicalUrl).toBe("https://example.com/works/my-tool");
		expect(result.matches).toHaveLength(1);
		expect(result.matches[0]?.contentId).toBe("tool-a");
		expect(result.matches[0]?.manageable).toBe(false);
		expect(result.matches[0]?.packageId).toBeUndefined();

		const ownLookup = await env.handler(
			req("/publisher/v1/listings/lookup", {
				method: "POST",
				cookie: cookieA,
				body: { url: CANONICAL_URL },
			}),
		);
		const own = (await ownLookup.json()) as {
			matches: { manageable: boolean; packageId?: string }[];
		};
		expect(own.matches[0]?.manageable).toBe(true);
		expect(own.matches[0]?.packageId).toBe(packageId);

		// Non-HTTPS URLs are rejected.
		const bad = await env.handler(
			req("/publisher/v1/listings/lookup", {
				method: "POST",
				cookie: cookieA,
				body: { url: "http://example.com/x" },
			}),
		);
		expect(bad.status).toBe(400);
	});

	it("writes consent records on publish and on revise of a live listing", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const { packageId } = await createListing(
			env.handler,
			cookie,
			"consent-tool",
		);
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);

		const consents = await env.handler(
			req(`/publisher/v1/packages/${packageId}/consents`, { cookie }),
		);
		expect(consents.status).toBe(200);
		expect(consents.headers.get("cache-control")).toBe("no-store");
		const first = (await consents.json()) as {
			items: { termsVersion: string; declaredCategory: string }[];
		};
		expect(first.items).toHaveLength(1);
		expect(first.items[0]?.termsVersion).toBe("2026-12-terms-v1");
		expect(first.items[0]?.declaredCategory).toBe("author");

		// Revise the live listing: payload replace + fresh consent record.
		const revise = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: listingBody("consent-tool", { version: "1.1.0" }),
			}),
		);
		expect(revise.status).toBe(200);

		const after = await env.handler(
			req(`/publisher/v1/packages/${packageId}/consents`, { cookie }),
		);
		const second = (await after.json()) as { items: unknown[] };
		expect(second.items).toHaveLength(2);
	});

	it("holds and restores a published listing via moderation", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const admin = await login(env.handler, env.github, ADMIN_ID, "adminuser");
		const { packageId } = await createListing(env.handler, cookie, "hold-tool");
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		env.adminGithubUserIds.delete(1);
		expect(
			(
				await env.handler(
					req("/catalog/v1/contents/hold-tool?include=external-listings"),
				)
			).status,
		).toBe(200);

		// Non-admin cannot hold.
		const forbidden = await env.handler(
			req(`/publisher/v1/moderation/packages/${packageId}/hold`, {
				method: "POST",
				cookie,
				body: { reason: "test" },
			}),
		);
		expect(forbidden.status).toBe(403);

		const hold = await env.handler(
			req(`/publisher/v1/moderation/packages/${packageId}/hold`, {
				method: "POST",
				cookie: admin,
				body: { reason: "under review" },
			}),
		);
		expect(hold.status).toBe(200);
		const held = (await hold.json()) as { held?: boolean; status: string };
		expect(held.held).toBe(true);
		expect(held.status).toBe("published");

		// Held rows answer the same 404 as draft/revoked — in both the
		// default and the opted-in audience.
		for (const suffix of ["", "?include=external-listings"]) {
			expect(
				(await env.handler(req(`/catalog/v1/contents/hold-tool${suffix}`)))
					.status,
			).toBe(404);
		}

		const restore = await env.handler(
			req(`/publisher/v1/moderation/packages/${packageId}/restore`, {
				method: "POST",
				cookie: admin,
			}),
		);
		expect(restore.status).toBe(200);
		expect(
			(
				await env.handler(
					req("/catalog/v1/contents/hold-tool?include=external-listings"),
				)
			).status,
		).toBe(200);
	});

	it("accepts public disputes and exposes a minimal receipt", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const admin = await login(env.handler, env.github, ADMIN_ID, "adminuser");
		const { packageId } = await createListing(
			env.handler,
			cookie,
			"dispute-tool",
		);
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);

		// Unauthenticated intake.
		const created = await env.handler(
			req("/publisher/v1/disputes", {
				method: "POST",
				body: {
					kind: "unauthorized-redistribution",
					contentId: "dispute-tool",
					targetVersion: "1.0.0",
					targetUrl: "https://example.com/works/my-tool",
					claimantName: "Claimant",
					replyTo: "claimant@example.com",
					detail: "This listing is not mine.",
				},
			}),
		);
		expect(created.status).toBe(201);
		const receipt = (await created.json()) as {
			receiptNumber: string;
			kind: string;
			status: string;
		};
		expect(receipt.receiptNumber).toMatch(/^DSP-/);
		expect(receipt.status).toBe("received");

		const lookup = await env.handler(
			req(`/publisher/v1/disputes/${receipt.receiptNumber}`),
		);
		expect(lookup.status).toBe(200);
		expect(((await lookup.json()) as { status: string }).status).toBe(
			"received",
		);

		// replyTo is required.
		const missing = await env.handler(
			req("/publisher/v1/disputes", {
				method: "POST",
				body: { kind: "correction" },
			}),
		);
		expect(missing.status).toBe(400);

		// Admin moderation: list + transition.
		const list = await env.handler(
			req("/publisher/v1/moderation/disputes", { cookie: admin }),
		);
		expect(list.status).toBe(200);
		const listed = (await list.json()) as {
			items: { disputeId: string; packageId?: string }[];
		};
		expect(listed.items).toHaveLength(1);
		expect(listed.items[0]?.packageId).toBe(packageId);

		const disputeId = listed.items[0]!.disputeId;
		const update = await env.handler(
			req(`/publisher/v1/moderation/disputes/${disputeId}/status`, {
				method: "POST",
				cookie: admin,
				body: { status: "in_review" },
			}),
		);
		expect(update.status).toBe(200);
		expect(((await update.json()) as { status: string }).status).toBe(
			"in_review",
		);

		// Terminal states cannot reopen; re-asserting is idempotent.
		const close = await env.handler(
			req(`/publisher/v1/moderation/disputes/${disputeId}/status`, {
				method: "POST",
				cookie: admin,
				body: { status: "resolved" },
			}),
		);
		expect(close.status).toBe(200);
		const reopen = await env.handler(
			req(`/publisher/v1/moderation/disputes/${disputeId}/status`, {
				method: "POST",
				cookie: admin,
				body: { status: "received" },
			}),
		);
		expect(reopen.status).toBe(409);
		const again = await env.handler(
			req(`/publisher/v1/moderation/disputes/${disputeId}/status`, {
				method: "POST",
				cookie: admin,
				body: { status: "resolved" },
			}),
		);
		expect(again.status).toBe(200);
	});

	it("caps dispute intake per client IP and never leaks the hash publicly", async () => {
		const { executor } = createInMemoryCatalogDb(MIGRATION_SQL);
		const packages = new SqlPackageRepo(executor);
		const catalog = new SqlCatalogRepo(executor);
		const assets = createMemoryAssetStore();
		const fetchImpl = makeFetch({ userId: 1, login: "user1" });
		const config: PublisherConfig = {
			githubWebhookSecret: "test-secret",
			disputeIntakeDailyLimitPerIp: 2,
		};
		const now = () => new Date("2026-06-01T00:00:00Z");
		const authStore = createMemoryAuthStore();
		const deps: PublisherDeps = {
			packages,
			catalog,
			officialCatalog: createMemoryOfficialCatalog(),
			assets,
			authStore,
			authHandler: createAuthHandler({
				store: authStore,
				oauth: { clientId: "cid", clientSecret: "csec" },
				fetchImpl,
				now,
			}),
			config,
			fetchImpl,
			now,
		};
		const handler = createPublisherHandler(deps);
		const dispute = (ip: string) =>
			handler(
				req("/publisher/v1/disputes", {
					method: "POST",
					ip,
					body: { kind: "correction", replyTo: "a@example.com" },
				}),
			);

		expect((await dispute("203.0.113.10")).status).toBe(201);
		expect((await dispute("203.0.113.10")).status).toBe(201);
		const limited = await dispute("203.0.113.10");
		expect(limited.status).toBe(429);
		expect(
			((await limited.json()) as { error: { code: string } }).error.code,
		).toBe("rate_limited");
		// A different address is unaffected.
		expect((await dispute("198.51.100.7")).status).toBe(201);

		// The stored hash is keyed — not the raw IP — and never appears in
		// the public receipt or the disputes list projection's public side.
		const stored = await packages.listDisputes({ limit: 10, offset: 0 });
		for (const row of stored.items) {
			expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
			expect(row.ipHash).not.toContain("203.0.113.10");
		}
		const receiptNumber = stored.items[0]!.receiptNumber;
		const receiptBody = await (
			await handler(req(`/publisher/v1/disputes/${receiptNumber}`))
		).json();
		expect(receiptBody).not.toHaveProperty("ipHash");
		expect(receiptBody).not.toHaveProperty("replyTo");
	});

	it("rejects listing edits on archive packages and non-owners", async () => {
		const env = makeEnv();
		const cookieA = await login(env.handler, env.github, 1, "user1");
		const cookieB = await login(env.handler, env.github, 2, "user2");

		// Archive package create + PUT listing must 409.
		const archive = await env.handler(
			req("/publisher/v1/packages", {
				method: "POST",
				cookie: cookieA,
				body: {
					contentId: "archive-pkg",
					version: "1.0.0",
					type: "plugin",
					title: "Archive",
					description: "desc",
					platforms: ["after-effects"],
					license: { id: "MIT" },
				},
			}),
		);
		const archiveRecord = (await archive.json()) as { packageId: string };
		const wrongKind = await env.handler(
			req(`/publisher/v1/packages/${archiveRecord.packageId}/listing`, {
				method: "PUT",
				cookie: cookieA,
				body: listingBody("archive-pkg"),
			}),
		);
		expect(wrongKind.status).toBe(409);

		// Non-owner cannot update the listing — and cannot read the
		// owner-only audit surfaces either.
		const { packageId } = await createListing(
			env.handler,
			cookieA,
			"owned-tool",
		);
		const forbidden = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie: cookieB,
				body: listingBody("owned-tool"),
			}),
		);
		expect(forbidden.status).toBe(403);
		for (const suffix of ["", "/consents", "/links", "/archive-manifest"]) {
			const read = await env.handler(
				req(`/publisher/v1/packages/${packageId}${suffix}`, {
					cookie: cookieB,
				}),
			);
			expect(read.status).toBe(403);
		}
		// Unauthenticated reads are rejected before ownership is checked.
		const anon = await env.handler(
			req(`/publisher/v1/packages/${packageId}/consents`),
		);
		expect(anon.status).toBe(401);
	});

	it("requires current admin permission for listing publication but permits owner revocation", async () => {
		const env = makeEnv();
		const body = listingBody("unauthorized-tool");
		const anonymous = await env.handler(
			req("/publisher/v1/listings", { method: "POST", body }),
		);
		expect(anonymous.status).toBe(401);
		const creator = await login(env.handler, env.github, 2, "user2");
		const deniedCreate = await env.handler(
			req("/publisher/v1/listings", { method: "POST", cookie: creator, body }),
		);
		expect(deniedCreate.status).toBe(403);
		const creatorList = await env.handler(
			req("/publisher/v1/packages", { cookie: creator }),
		);
		expect(creatorList.status).toBe(200);
		expect(((await creatorList.json()) as PackageListResponse).items).toEqual(
			[],
		);

		const owner = await login(env.handler, env.github, 1, "user1");
		const draft = await createListing(env.handler, owner, "draft-tool");
		const published = await createListing(env.handler, owner, "published-tool");
		expect(
			(
				await env.handler(
					req(`/publisher/v1/packages/${published.packageId}/publish`, {
						method: "POST",
						cookie: owner,
					}),
				)
			).status,
		).toBe(200);
		const catalogPath =
			"/catalog/v1/contents/published-tool?include=external-listings";
		const beforeResponse = await env.handler(req(catalogPath));
		expect(beforeResponse.status).toBe(200);
		const before = (await beforeResponse.json()) as CatalogEntry;
		expect(before.revision).toBe(1);
		env.adminGithubUserIds.delete(1);
		for (const entry of [draft, published]) {
			const path = `/publisher/v1/packages/${entry.packageId}`;
			expect(
				(
					await env.handler(
						req(`${path}/publish`, { method: "POST", cookie: owner }),
					)
				).status,
			).toBe(403);
			expect(
				(
					await env.handler(
						req(`${path}/listing`, {
							method: "PUT",
							cookie: owner,
							body: listingBody(
								entry === draft ? "draft-tool" : "published-tool",
								{ version: "1.0.1" },
							),
						}),
					)
				).status,
			).toBe(403);
			expect(
				(
					await env.handler(
						req(`${path}/links`, {
							method: "PUT",
							cookie: owner,
							body: { links: [] },
						}),
					)
				).status,
			).toBe(403);
			expect(
				(
					await env.handler(
						req(`${path}/archive`, { method: "PUT", cookie: owner }),
					)
				).status,
			).toBe(409);
			expect(
				(
					await env.handler(
						req(`${path}/source/github`, {
							method: "POST",
							cookie: owner,
							body: { repo: "owner/repo" },
						}),
					)
				).status,
			).toBe(409);
		}
		const draftRead = await env.handler(
			req(`/publisher/v1/packages/${draft.packageId}`, { cookie: owner }),
		);
		expect(((await draftRead.json()) as PackageRecord).status).toBe("draft");
		expect(
			(
				await env.handler(
					req("/catalog/v1/contents/draft-tool?include=external-listings"),
				)
			).status,
		).toBe(404);
		const afterResponse = await env.handler(req(catalogPath));
		expect(afterResponse.status).toBe(200);
		expect(await afterResponse.json()).toEqual(before);
		expect(
			(
				await env.handler(
					req(`/publisher/v1/packages/${published.packageId}/revoke`, {
						method: "POST",
						cookie: owner,
					}),
				)
			).status,
		).toBe(200);
		expect((await env.handler(req(catalogPath))).status).toBe(404);
	});

	it("rejects non-HTTPS public link URLs on create and revise", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const withListing = (patch: Record<string, unknown>) => {
			const body = listingBody("scheme-tool");
			return {
				...body,
				listing: { ...body.listing, ...patch },
			};
		};
		const post = (body: unknown) =>
			env.handler(
				req("/publisher/v1/listings", {
					method: "POST",
					cookie,
					body,
				}),
			);

		// `javascript:` / `http:` on author/presenter/license URLs would be
		// stored and later rendered as public catalog anchors — reject at
		// the write boundary.
		for (const patch of [
			{ authorUrl: "javascript:alert(1)" },
			{ presenterUrl: "http://example.com/p" },
			{ license: { id: "MIT", url: "javascript:alert(1)" } },
			{ license: { id: "MIT", url: "http://example.com/license" } },
		]) {
			const response = await post(withListing(patch));
			expect(response.status).toBe(400);
		}

		// HTTPS links are accepted.
		const ok = await post(
			withListing({
				authorUrl: "https://example.com/author",
				presenterUrl: "https://example.com/presenter",
				license: { id: "MIT", url: "https://example.com/license" },
			}),
		);
		expect(ok.status).toBe(201);
		const { packageId } = (await ok.json()) as { packageId: string };

		// The same rule applies when revising a live listing.
		const badRevise = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: withListing({ authorUrl: "data:text/html,x" }),
			}),
		);
		expect(badRevise.status).toBe(400);
	});

	it("enforces SemVer monotonicity and allocates a revision on published listing edits", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const { packageId } = await createListing(
			env.handler,
			cookie,
			"revise-tool",
		);
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		const before = (await (
			await env.handler(
				req("/catalog/v1/contents/revise-tool?include=external-listings"),
			)
		).json()) as CatalogEntry;
		expect(before.revision).toBe(1);

		// Downgrade / same-version edits on the live entry are rejected.
		for (const version of ["0.9.0", "1.0.0"]) {
			const rejected = await env.handler(
				req(`/publisher/v1/packages/${packageId}/listing`, {
					method: "PUT",
					cookie,
					body: listingBody("revise-tool", { version }),
				}),
			);
			expect(rejected.status).toBe(409);
		}

		// A strictly greater version revises the entry and bumps revision.
		const revised = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: listingBody("revise-tool", {
					version: "1.1.0",
					title: "Revised Tool",
				}),
			}),
		);
		expect(revised.status).toBe(200);
		const after = (await (
			await env.handler(
				req("/catalog/v1/contents/revise-tool?include=external-listings"),
			)
		).json()) as CatalogEntry;
		expect(after.revision).toBe(2);
		expect(after.title).toBe("Revised Tool");
	});

	it("returns editable listing metadata so edits round-trip without data loss", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const body = listingBody("meta-tool", {
			category: "video-effect",
			tags: ["after-effects", "effects"],
			platforms: ["premiere-pro", "davinci-resolve"],
			compatibility: { minAppVersion: "24.0" },
		});
		const created = await env.handler(
			req("/publisher/v1/listings", {
				method: "POST",
				cookie,
				body,
			}),
		);
		expect(created.status).toBe(201);
		const record = (await created.json()) as PackageRecord;
		const { packageId } = record;
		const meta = {
			description: body.description,
			category: "video-effect",
			tags: ["after-effects", "effects"],
			platforms: ["premiere-pro", "davinci-resolve"],
			compatibility: { minAppVersion: "24.0" },
		};
		const normalizedListing = {
			...body.listing,
			canonicalUrl: "https://example.com/works/my-tool",
		};
		const assertRecord = (
			value: PackageRecord,
			listing: unknown,
			listingMeta: unknown,
		) => {
			expect(value.listing).toEqual(listing);
			expect(value.listingMeta).toEqual(listingMeta);
			for (const key of [
				"listingPayload",
				"canonicalUrl",
				"stateVersion",
				"manifest",
				"assetKey",
				"assetFileName",
				"revision",
				"publishedVersion",
				"authorName",
				"holdReason",
			]) {
				expect(value).not.toHaveProperty(key);
			}
		};
		assertRecord(record, normalizedListing, meta);
		const listResponse = await env.handler(
			req("/publisher/v1/packages", { cookie }),
		);
		expect(listResponse.status).toBe(200);
		const list = (await listResponse.json()) as PackageListResponse;
		expect(list.items).toHaveLength(1);
		assertRecord(list.items[0]!, normalizedListing, meta);
		const detail = await env.handler(
			req(`/publisher/v1/packages/${packageId}`, { cookie }),
		);
		expect(detail.status).toBe(200);
		assertRecord(
			(await detail.json()) as PackageRecord,
			normalizedListing,
			meta,
		);

		const revised = {
			...body,
			version: "1.0.1",
			description: "A revised description.",
			listing: {
				...body.listing,
				purpose: "Extends After Effects compositions.",
			},
		};
		const put = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: revised,
			}),
		);
		expect(put.status).toBe(200);
		const revisedMeta = { ...meta, description: revised.description };
		assertRecord(
			(await put.json()) as PackageRecord,
			{ ...normalizedListing, purpose: revised.listing.purpose },
			revisedMeta,
		);
		const reload = await env.handler(
			req(`/publisher/v1/packages/${packageId}`, { cookie }),
		);
		expect(reload.status).toBe(200);
		assertRecord(
			(await reload.json()) as PackageRecord,
			{ ...normalizedListing, purpose: revised.listing.purpose },
			revisedMeta,
		);
	});
});
