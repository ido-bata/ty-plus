import { readFileSync } from "node:fs";
import type {
	CatalogEntry,
	PackageListResponse,
	PackageRecord,
} from "@ty-plus/catalog";
import { createMemoryAssetStore } from "@ty-plus/catalog/adapters/asset-store";
import { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import { SqlPackageRepo } from "@ty-plus/catalog/adapters/package-repo";
import type {
	SqlBatchOperation,
	SqlExecutor,
} from "@ty-plus/catalog/adapters/sql";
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
	"0007_consent_version_change.sql",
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

function makeEnv(
	options: { wrapSql?: (executor: SqlExecutor) => SqlExecutor } = {},
) {
	const { executor: baseExecutor } = createInMemoryCatalogDb(MIGRATION_SQL);
	const executor = options.wrapSql?.(baseExecutor) ?? baseExecutor;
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
		// The work version stays put — corrections never bump it (#1208).
		const revise = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: {
					...listingBody("consent-tool"),
					expectedRevision: 1,
					listing: {
						...listingBody("consent-tool").listing,
						purpose: "Extended purpose.",
					},
				},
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

	it("preserves the work version and bumps revision only on real listing changes", async () => {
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
		const catalogEntry = async () =>
			(await (
				await env.handler(
					req("/catalog/v1/contents/revise-tool?include=external-listings"),
				)
			).json()) as CatalogEntry;
		expect((await catalogEntry()).revision).toBe(1);

		// A version change smuggled into the correction PUT is rejected —
		// versions move only through the explicit version operation.
		for (const version of ["0.9.0", "1.0.0", "1.1.0"]) {
			const rejected = await env.handler(
				req(`/publisher/v1/packages/${packageId}/listing`, {
					method: "PUT",
					cookie,
					body: {
						...listingBody("revise-tool", { version }),
						expectedRevision: 1,
					},
				}),
			);
			expect(rejected.status).toBe(version === "1.0.0" ? 200 : 409);
		}

		// A published listing requires the edit-start token; a stale one
		// conflicts.
		const missing = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: listingBody("revise-tool", { title: "No token" }),
			}),
		);
		expect(missing.status).toBe(400);
		for (const expectedRevision of [0, 99]) {
			const conflicted = await env.handler(
				req(`/publisher/v1/packages/${packageId}/listing`, {
					method: "PUT",
					cookie,
					body: {
						...listingBody("revise-tool", { title: "Stale edit" }),
						expectedRevision,
					},
				}),
			);
			expect(conflicted.status).toBe(409);
		}

		// An unchanged resend is a no-op: revision and consents stay put.
		const resend = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: { ...listingBody("revise-tool"), expectedRevision: 1 },
			}),
		);
		expect(resend.status).toBe(200);
		expect((await catalogEntry()).revision).toBe(1);

		// A real correction keeps the work version and bumps only the
		// listing revision.
		const base = listingBody("revise-tool");
		const corrected = listingBody("revise-tool", {
			title: "Corrected Tool",
			listing: {
				...base.listing,
				license: {
					...base.listing.license,
					url: "https://example.com/LICENSE",
				},
			},
		});
		const revised = await env.handler(
			req(`/publisher/v1/packages/${packageId}/listing`, {
				method: "PUT",
				cookie,
				body: { ...corrected, expectedRevision: 1 },
			}),
		);
		expect(revised.status).toBe(200);
		const record = (await revised.json()) as PackageRecord;
		expect(record.version).toBe("1.0.0");
		expect(record.revision).toBe(2);
		const after = await catalogEntry();
		expect(after.revision).toBe(2);
		expect(after.title).toBe("Corrected Tool");
	});

	it("changes the work version only through the explicit version operation", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const { packageId } = await createListing(
			env.handler,
			cookie,
			"version-tool",
		);
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		const putVersion = (body: unknown) =>
			env.handler(
				req(`/publisher/v1/packages/${packageId}/version`, {
					method: "PUT",
					cookie,
					body,
				}),
			);
		const consents = async () =>
			(
				(await (
					await env.handler(
						req(`/publisher/v1/packages/${packageId}/consents`, { cookie }),
					)
				).json()) as { items: Record<string, unknown>[] }
			).items;

		// Ordinary update: strict SemVer increase, no correction needed.
		const bump = await putVersion({ version: "1.1.0", expectedRevision: 1 });
		expect(bump.status).toBe(200);
		expect(((await bump.json()) as PackageRecord).version).toBe("1.1.0");

		// Regression without a recorded basis is refused; the revision
		// keeps moving forward on the accepted correction.
		const refused = await putVersion({
			version: "1.0.9",
			expectedRevision: 2,
		});
		expect(refused.status).toBe(409);
		const fix = await putVersion({
			version: "1.0.0",
			expectedRevision: 2,
			correction: { reason: "Upstream release was misrecorded as 1.1.0." },
		});
		expect(fix.status).toBe(200);
		const fixed = (await fix.json()) as PackageRecord;
		expect(fixed.version).toBe("1.0.0");
		expect(fixed.revision).toBe(3);

		// The consent trail distinguishes the correction from an update
		// and keeps every intermediate version.
		const records = await consents();
		expect(records).toHaveLength(3);
		// consented_at is fixed in tests, so ordering falls back to the
		// random consent id — select the correction record explicitly.
		const last = records
			.map(
				(r) =>
					r.versionChange as
						| { from: string; to: string; kind: string; reason?: string }
						| undefined,
			)
			.find((v) => v?.kind === "correction");
		expect(last).toMatchObject({
			from: "1.1.0",
			to: "1.0.0",
			kind: "correction",
		});
		expect(last?.reason).toContain("misrecorded");

		// Clearing to unknown is also a correction; setting a version on
		// an unknown baseline is an ordinary update.
		const clear = await putVersion({
			version: null,
			expectedRevision: 3,
			correction: { reason: "Upstream publishes no versions." },
		});
		expect(clear.status).toBe(200);
		expect(((await clear.json()) as PackageRecord).version).toBeUndefined();
		const set = await putVersion({
			version: "2.0.0",
			expectedRevision: 4,
		});
		expect(set.status).toBe(200);
		expect(((await set.json()) as PackageRecord).version).toBe("2.0.0");
	});

	it("keeps an unknown work version unknown end to end", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const created = await env.handler(
			req("/publisher/v1/listings", {
				method: "POST",
				cookie,
				body: (() => {
					const body = listingBody("unversioned-tool") as Record<
						string,
						unknown
					>;
					delete body.version;
					return body;
				})(),
			}),
		);
		expect(created.status).toBe(201);
		const draft = (await created.json()) as PackageRecord;
		expect(draft.version).toBeUndefined();
		const { packageId } = draft;
		await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		const entry = (await (
			await env.handler(
				req("/catalog/v1/contents/unversioned-tool?include=external-listings"),
			)
		).json()) as CatalogEntry;
		expect(entry.listing).toBeDefined();
		const consents = (await (
			await env.handler(
				req(`/publisher/v1/packages/${packageId}/consents`, { cookie }),
			)
		).json()) as { items: Record<string, unknown>[] };
		expect(consents.items[0]).not.toHaveProperty("workVersion");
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

describe("consent audit atomicity (Issue #1210)", () => {
	/**
	 * Fault seam: while armed, any batch operation that writes
	 * `consent_records` is replaced by a statement that cannot prepare,
	 * so the real transaction rollback — not a pre-flight rejection —
	 * is what the test observes.
	 */
	function breakConsentWrites(armed: { value: boolean }) {
		return (inner: SqlExecutor): SqlExecutor => ({
			prepare: (sql) => inner.prepare(sql),
			...(inner.batch
				? {
						batch: (operations: readonly SqlBatchOperation[]) =>
							armed.value
								? inner.batch!(
										operations.map((operation) =>
											operation.sql.includes("consent_records")
												? {
														...operation,
														sql: "INSERT INTO missing_table_1210 DEFAULT VALUES",
													}
												: operation,
										),
									)
								: inner.batch!(operations),
					}
				: {}),
		});
	}

	async function publishedListing(
		env: ReturnType<typeof makeEnv>,
		cookie: string,
		contentId: string,
	): Promise<string> {
		const { packageId } = await createListing(env.handler, cookie, contentId);
		const publish = await env.handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(200);
		return packageId;
	}

	const consentsOf = async (
		env: ReturnType<typeof makeEnv>,
		cookie: string,
		packageId: string,
	) =>
		(
			(await (
				await env.handler(
					req(`/publisher/v1/packages/${packageId}/consents`, { cookie }),
				)
			).json()) as { items: Record<string, unknown>[] }
		).items;

	it("rolls back the version change when the consent audit write fails", async () => {
		const fault = { value: false };
		const env = makeEnv({ wrapSql: breakConsentWrites(fault) });
		const cookie = await login(env.handler, env.github, 1, "user1");
		const packageId = await publishedListing(env, cookie, "atomic-tool");
		const putVersion = () =>
			env.handler(
				req(`/publisher/v1/packages/${packageId}/version`, {
					method: "PUT",
					cookie,
					body: { version: "1.1.0", expectedRevision: 1 },
				}),
			);
		const recordOf = async () =>
			(await (
				await env.handler(
					req(`/publisher/v1/packages/${packageId}`, { cookie }),
				)
			).json()) as PackageRecord;

		// Armed: the consent insert fails inside the batch, the whole
		// commit rolls back — no success response, version and revision
		// stay at the previous values, and no orphaned history appears.
		fault.value = true;
		const failed = await putVersion();
		expect(failed.status).toBe(500);
		const afterFailure = await recordOf();
		expect(afterFailure.version).toBe("1.0.0");
		expect(afterFailure.revision).toBe(1);
		expect(await consentsOf(env, cookie, packageId)).toHaveLength(1);

		// Disarmed retry of the identical request succeeds: exactly one
		// version change and exactly one matching consent record.
		fault.value = false;
		const retried = await putVersion();
		expect(retried.status).toBe(200);
		const committed = (await retried.json()) as PackageRecord;
		expect(committed.version).toBe("1.1.0");
		// `allocateRevision` claims its number outside the batch, so the
		// rolled-back attempt leaves a gap: the retry lands on revision 3.
		expect(committed.revision).toBe(3);
		const records = await consentsOf(env, cookie, packageId);
		expect(records).toHaveLength(2);
		const audit = records.find(
			(r) =>
				(r.versionChange as { kind?: string } | undefined)?.kind === "update",
		);
		expect(audit?.versionChange).toMatchObject({
			from: "1.0.0",
			to: "1.1.0",
			kind: "update",
		});
	});

	it("leaves version, revision and history untouched on conflict, resend and denial", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 1, "user1");
		const other = await login(env.handler, env.github, 2, "user2");
		const packageId = await publishedListing(env, cookie, "guarded-tool");
		const putVersion = (body: unknown, who = cookie) =>
			env.handler(
				req(`/publisher/v1/packages/${packageId}/version`, {
					method: "PUT",
					cookie: who,
					body,
				}),
			);
		const snapshot = async () => ({
			record: (await (
				await env.handler(
					req(`/publisher/v1/packages/${packageId}`, { cookie }),
				)
			).json()) as PackageRecord,
			consents: await consentsOf(env, cookie, packageId),
		});

		// Stale expectedRevision conflicts before any write.
		const stale = await putVersion({
			version: "9.9.9",
			expectedRevision: 99,
			correction: { reason: "stale attempt" },
		});
		expect(stale.status).toBe(409);
		let state = await snapshot();
		expect(state.record.version).toBe("1.0.0");
		expect(state.record.revision).toBe(1);
		expect(state.consents).toHaveLength(1);

		// Same-version resend is a no-op: no revision, no consent.
		const resend = await putVersion({
			version: "1.0.0",
			expectedRevision: 1,
		});
		expect(resend.status).toBe(200);
		state = await snapshot();
		expect(state.record.version).toBe("1.0.0");
		expect(state.record.revision).toBe(1);
		expect(state.consents).toHaveLength(1);

		// A non-owner is denied before any write.
		const denied = await putVersion(
			{ version: "1.1.0", expectedRevision: 1 },
			other,
		);
		expect(denied.status).toBe(403);
		state = await snapshot();
		expect(state.record.version).toBe("1.0.0");
		expect(state.record.revision).toBe(1);
		expect(state.consents).toHaveLength(1);
	});
});
