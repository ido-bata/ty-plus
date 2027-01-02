import { readFileSync } from "node:fs";
import {
	type CatalogAssetStore,
	type CatalogEntry,
	CatalogUnavailableError,
} from "@ty-plus/catalog";
import {
	createMemoryAssetStore,
	createR2AssetStore,
} from "@ty-plus/catalog/adapters/asset-store";
import { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import {
	type PackageRow,
	SqlPackageRepo,
} from "@ty-plus/catalog/adapters/package-repo";
import type {
	SqlBatchOperation,
	SqlExecutor,
	SqlStatement,
} from "@ty-plus/catalog/adapters/sql";
import { createInMemoryCatalogDb } from "@ty-plus/catalog/adapters/sqlite";
import { describe, expect, it } from "vitest";
import { createAuthHandler } from "./auth/handler";
import { createMemoryAuthStore } from "./auth/oauth/memory-store";
import { hmacSha256Hex, sha256Hex } from "./crypto";
import {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";
import { createMemoryOfficialCatalog } from "./testkit/official-catalog";
import { createMemoryR2Bucket } from "./testkit/r2-memory";
import { buildZip, packageZip } from "./testkit/zip-builder";

/**
 * Isolated-environment integration tests for the dynamic publishing
 * plane: real handler + real SQL (node:sqlite running the production
 * migration) + in-memory asset store + the landed `/auth/v1` plane
 * (Issue #1003, in-memory AuthStore) + scripted GitHub fetch. Covers the
 * Issue #1004 acceptance flows end to end.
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
const WEBHOOK_SECRET = "test-webhook-secret";
const ADMIN_ID = 999;

interface FakeGitHub {
	/** Current user returned by GET /user (Bearer token = `tok-<login>`). */
	userId: number;
	login: string;
	/** repo -> tag -> release payload */
	releases: Map<string, Map<string, unknown>>;
	/** asset URL -> bytes */
	assets: Map<string, Uint8Array>;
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
		const releaseMatch =
			/^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/([^/]+)$/.exec(
				parsed.pathname,
			);
		if (parsed.origin === "https://api.github.com" && releaseMatch) {
			const [, repo, tag] = releaseMatch;
			const release = github.releases
				.get(repo ?? "")
				?.get(decodeURIComponent(tag ?? ""));
			if (!release) {
				return new Response("not found", { status: 404 });
			}
			return Response.json(release);
		}
		const latestMatch = /^\/repos\/([^/]+\/[^/]+)\/releases\/latest$/.exec(
			parsed.pathname,
		);
		if (parsed.origin === "https://api.github.com" && latestMatch) {
			const repo = latestMatch[1] ?? "";
			const tags = github.releases.get(repo);
			const lastTag = tags ? [...tags.keys()].at(-1) : undefined;
			const release = lastTag ? tags?.get(lastTag) : undefined;
			if (!release) {
				return new Response("not found", { status: 404 });
			}
			return Response.json(release);
		}
		const asset = github.assets.get(url);
		if (asset) {
			return new Response(
				asset.buffer.slice(
					asset.byteOffset,
					asset.byteOffset + asset.byteLength,
				) as ArrayBuffer,
				{ status: 200 },
			);
		}
		return new Response(`unmocked fetch: ${url}`, { status: 500 });
	}) as typeof fetch;
}

interface EnvOptions {
	maxArchiveBytes?: number;
	maxPackagesPerCreator?: number;
	/** Fault-injection seam: substitute the asset store (Issue #1030). */
	assets?: CatalogAssetStore;
	/** Fault-injection seam: wrap the SQL executor (Issue #1030). */
	wrapSql?: (executor: SqlExecutor) => SqlExecutor;
}

function makeEnv(options: EnvOptions = {}) {
	const { executor: baseExecutor } = createInMemoryCatalogDb(MIGRATION_SQL);
	const executor = options.wrapSql?.(baseExecutor) ?? baseExecutor;
	const packages = new SqlPackageRepo(executor);
	const catalog = new SqlCatalogRepo(executor);
	const assets = options.assets ?? createMemoryAssetStore();
	const github: FakeGitHub = {
		userId: 12345,
		login: "testuser",
		releases: new Map(),
		assets: new Map(),
	};
	const fetchImpl = makeFetch(github);
	const config: PublisherConfig = {
		githubWebhookSecret: WEBHOOK_SECRET,
		...(options.maxArchiveBytes !== undefined
			? { maxArchiveBytes: options.maxArchiveBytes }
			: {}),
		...(options.maxPackagesPerCreator !== undefined
			? { maxPackagesPerCreator: options.maxPackagesPerCreator }
			: {}),
	};
	const now = () => new Date("2026-06-01T00:00:00Z");
	// The landed auth plane (Issue #1003): in-memory AuthStore + real
	// /auth/v1 handler, delegated to by the publisher handler.
	const authStore = createMemoryAuthStore();
	const authHandler = createAuthHandler({
		store: authStore,
		oauth: {
			clientId: "cid",
			clientSecret: "csec",
			adminGithubUserIds: new Set([ADMIN_ID]),
		},
		fetchImpl,
		now,
	});
	const officialCatalog = createMemoryOfficialCatalog();
	const deps: PublisherDeps = {
		packages,
		catalog,
		officialCatalog,
		assets,
		authStore,
		authHandler,
		// Mirror production wiring: the live allowlist is re-evaluated on
		// every authenticated request, not only at login.
		rolePolicy: { adminGithubUserIds: new Set([ADMIN_ID]) },
		config,
		fetchImpl,
		now,
	};
	return {
		handler: createPublisherHandler(deps),
		github,
		assets,
		packages,
		catalog,
		officialCatalog,
		authStore,
	};
}

/** Drive the real OAuth flow and return the session cookie header. */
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
	expect(start.status).toBe(302);
	const location = start.headers.get("location") ?? "";
	const state = new URL(location).searchParams.get("state") ?? "";
	expect(state).not.toBe("");
	const binding = start.headers.getSetCookie()[0]!.split(";")[0]!;
	const callback = await handler(
		new Request(
			`${ORIGIN}/auth/v1/github/callback?code=login-${loginName}&state=${state}`,
			{ headers: { cookie: binding } },
		),
	);
	expect(callback.status).toBe(302);
	const cookie = callback.headers.get("set-cookie") ?? "";
	expect(cookie).toContain("ty_plus_session=");
	expect(cookie).toContain("HttpOnly");
	return cookie.split(";")[0] ?? "";
}

function toBody(
	body: BodyInit | Uint8Array | null | undefined,
): BodyInit | null {
	if (body === null || body === undefined) {
		return null;
	}
	if (body instanceof Uint8Array) {
		return body.buffer.slice(
			body.byteOffset,
			body.byteOffset + body.byteLength,
		) as ArrayBuffer;
	}
	return body;
}

function req(
	path: string,
	init: {
		method?: string;
		cookie?: string;
		body?: BodyInit | Uint8Array | null;
		headers?: Record<string, string>;
	} = {},
): Request {
	const headers: Record<string, string> = { ...(init.headers ?? {}) };
	if (init.cookie) {
		headers.cookie = init.cookie;
	}
	return new Request(`${ORIGIN}${path}`, {
		method: init.method ?? "GET",
		headers,
		body: toBody(init.body),
	});
}

async function createPackage(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	contentId: string,
	version = "1.0.0",
): Promise<{ packageId: string }> {
	const response = await handler(
		req("/publisher/v1/packages", {
			method: "POST",
			cookie,
			body: JSON.stringify({
				contentId,
				version,
				type: "plugin",
				title: `Pkg ${contentId}`,
				description: "desc",
				platforms: ["after-effects"],
				license: { id: "MIT" },
			}),
			headers: { "content-type": "application/json" },
		}),
	);
	expect(response.status).toBe(201);
	const record = (await response.json()) as { packageId: string };
	return record;
}

async function publishZipFlow(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	contentId: string,
	version = "1.0.0",
): Promise<{ packageId: string; zip: Uint8Array; sha256: string }> {
	const { packageId } = await createPackage(
		handler,
		cookie,
		contentId,
		version,
	);
	const zip = await packageZip(contentId, version);
	const upload = await handler(
		req(`/publisher/v1/packages/${packageId}/archive`, {
			method: "PUT",
			cookie,
			body: zip,
		}),
	);
	expect(upload.status).toBe(200);
	const publish = await handler(
		req(`/publisher/v1/packages/${packageId}/publish`, {
			method: "POST",
			cookie,
		}),
	);
	expect(publish.status).toBe(200);
	const sha256 = await sha256Hex(zip);
	return { packageId, zip, sha256 };
}

describe("auth", () => {
	it("rejects unauthenticated publisher access", async () => {
		const { handler } = makeEnv();
		const response = await handler(
			req("/publisher/v1/packages", { method: "POST", body: "{}" }),
		);
		expect(response.status).toBe(401);
		expect(
			((await response.json()) as { error: { code: string } }).error.code,
		).toBe("unauthenticated");
	});

	it("serves session principal and logout", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 4242, "alice");
		const session = await handler(req("/auth/v1/session", { cookie }));
		expect(session.status).toBe(200);
		const body = (await session.json()) as {
			principal: { creatorId: string; role: string };
		};
		expect(body.principal.creatorId).toBe("github-4242");
		expect(body.principal.role).toBe("creator");

		const anon = await handler(req("/auth/v1/session"));
		expect(anon.status).toBe(401);

		const logout = await handler(
			req("/auth/v1/logout", { method: "POST", cookie }),
		);
		expect(logout.status).toBe(204);
		const after = await handler(req("/auth/v1/session", { cookie }));
		expect(after.status).toBe(401);
	});

	it("grants admin role only via the server allowlist", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, ADMIN_ID, "root");
		const session = await handler(req("/auth/v1/session", { cookie }));
		const body = (await session.json()) as { principal: { role: string } };
		expect(body.principal.role).toBe("admin");
	});

	it("re-evaluates the admin allowlist on every request", async () => {
		const {
			handler,
			github,
			packages,
			catalog,
			officialCatalog,
			assets,
			authStore,
		} = makeEnv();
		const admin = await login(handler, github, ADMIN_ID, "root");
		const before = await handler(
			req("/publisher/v1/moderation/packages", { cookie: admin }),
		);
		expect(before.status).toBe(200);

		// Simulate a redeploy whose allowlist no longer contains the user:
		// same stores and session cookie, narrowed policy on both planes.
		const now = () => new Date("2026-06-01T00:00:00Z");
		const narrowedAuth = createAuthHandler({
			store: authStore,
			oauth: {
				clientId: "cid",
				clientSecret: "csec",
				adminGithubUserIds: new Set<number>(),
			},
			fetchImpl: makeFetch(github),
			now,
		});
		const narrowed = createPublisherHandler({
			packages,
			catalog,
			officialCatalog,
			assets,
			authStore,
			authHandler: narrowedAuth,
			rolePolicy: { adminGithubUserIds: new Set<number>() },
			config: { githubWebhookSecret: WEBHOOK_SECRET },
			fetchImpl: makeFetch(github),
			now,
		});

		// The stored role snapshot still says admin, but every surface
		// resolves the live allowlist — session read and admin routes
		// agree the principal is now a plain creator.
		const me = await narrowed(req("/auth/v1/me", { cookie: admin }));
		const meBody = (await me.json()) as {
			principal: { role: string };
		};
		expect(meBody.principal.role).toBe("creator");
		const after = await narrowed(
			req("/publisher/v1/moderation/packages", { cookie: admin }),
		);
		expect(after.status).toBe(403);
	});

	it("rejects a replayed OAuth state", async () => {
		const { handler, github } = makeEnv();
		github.userId = 1;
		github.login = "x";
		const start = await handler(new Request(`${ORIGIN}/auth/v1/github/start`));
		const state =
			new URL(start.headers.get("location") ?? "").searchParams.get("state") ??
			"";
		const binding = start.headers.getSetCookie()[0]!.split(";")[0]!;
		const callback = new Request(
			`${ORIGIN}/auth/v1/github/callback?code=c&state=${state}`,
			{
				headers: { cookie: binding },
			},
		);
		const first = await handler(callback);
		expect(first.status).toBe(302);
		expect(first.headers.getSetCookie()[0]).toContain("ty_plus_session=");
		const replay = await handler(callback);
		expect(replay.status).toBe(302);
		expect(replay.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
	});
});

describe("ZIP publish -> catalog -> revoke", () => {
	it("returns the live manifest for an owned ZIP update", async () => {
		const { handler, github } = makeEnv();
		const owner = await login(handler, github, 111, "carol");
		const other = await login(handler, github, 112, "other");
		const { packageId } = await publishZipFlow(
			handler,
			owner,
			"grain-overlay",
			"1.0.0",
		);
		const base = `/publisher/v1/packages/${packageId}`;
		const staged = await handler(
			req(`${base}/archive`, {
				method: "PUT",
				cookie: owner,
				body: await packageZip("grain-overlay", "2.0.0"),
			}),
		);
		expect(staged.status).toBe(200);

		const path = `${base}/archive-manifest`;
		const response = await handler(req(path, { cookie: owner }));
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(await response.json()).toMatchObject({
			contentId: "grain-overlay",
			version: "1.0.0",
		});
		expect((await handler(req(path))).status).toBe(401);
		expect((await handler(req(path, { cookie: other }))).status).toBe(403);
	});

	it("publishes a ZIP, serves it via /catalog/v1 with matching sha256, then 404s after revoke", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 111, "carol");
		const { packageId, sha256 } = await publishZipFlow(
			handler,
			cookie,
			"grain-overlay",
			"1.0.0",
		);

		// Catalog detail
		const detail = await handler(req("/catalog/v1/contents/grain-overlay"));
		expect(detail.status).toBe(200);
		const entry = (await detail.json()) as {
			contentId: string;
			creatorId: string;
			revision: number;
			files: { name: string; sha256: string; size: number }[];
		};
		expect(entry.contentId).toBe("grain-overlay");
		expect(entry.creatorId).toBe("github-111");
		expect(entry.revision).toBe(1);
		expect(entry.files[0].sha256).toBe(sha256);

		// Search listing
		const search = await handler(req("/catalog/v1/contents?q=grain"));
		const searchBody = (await search.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(searchBody.total).toBe(1);
		expect(searchBody.items[0].contentId).toBe("grain-overlay");

		// Download descriptor -> asset bytes -> sha256 match
		const descriptor = await handler(
			req("/catalog/v1/contents/grain-overlay/download"),
		);
		expect(descriptor.status).toBe(200);
		const desc = (await descriptor.json()) as {
			url: string;
			sha256: string;
			fileName: string;
			revision: number;
		};
		expect(desc.sha256).toBe(sha256);
		const assetPath = new URL(desc.url).pathname;
		const asset = await handler(req(assetPath));
		expect(asset.status).toBe(200);
		const assetBytes = new Uint8Array(await asset.arrayBuffer());
		expect(await sha256Hex(assetBytes)).toBe(sha256);
		expect(asset.headers.get("cache-control")).toContain("immutable");

		// Revoke -> everything 404s
		const revoke = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(revoke.status).toBe(200);
		expect(
			(await handler(req("/catalog/v1/contents/grain-overlay"))).status,
		).toBe(404);
		expect(
			(await handler(req("/catalog/v1/contents/grain-overlay/download")))
				.status,
		).toBe(404);
		expect((await handler(req(assetPath))).status).toBe(404);
	});

	it("publishes a semver update as a new revision and drops the old asset URL", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 112, "dave");
		const { packageId } = await publishZipFlow(
			handler,
			cookie,
			"update-pack",
			"1.0.0",
		);

		const v2 = await packageZip("update-pack", "1.1.0");
		const upload = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: v2,
			}),
		);
		expect(upload.status).toBe(200);
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(200);
		const record = (await publish.json()) as { version: string };
		expect(record.version).toBe("1.1.0");

		const detail = await handler(req("/catalog/v1/contents/update-pack"));
		const entry = (await detail.json()) as {
			revision: number;
			version?: string;
		};
		expect(entry.revision).toBe(2);
		// Old revision URL is gone; new revision serves the new bytes.
		expect(
			(await handler(req("/assets/update-pack/r1/update-pack-r1.zip"))).status,
		).toBe(404);
		const newAsset = await handler(
			req("/assets/update-pack/r2/update-pack-r2.zip"),
		);
		expect(newAsset.status).toBe(200);
		expect(await sha256Hex(new Uint8Array(await newAsset.arrayBuffer()))).toBe(
			await sha256Hex(v2),
		);
	});
});

describe("GitHub release sync", () => {
	function registerRelease(
		github: FakeGitHub,
		repo: string,
		tag: string,
		zip: Uint8Array,
		assetName = "pkg.zip",
	) {
		const assetUrl = `https://github.com/${repo}/releases/download/${tag}/${assetName}`;
		github.assets.set(assetUrl, zip);
		let tags = github.releases.get(repo);
		if (!tags) {
			tags = new Map();
			github.releases.set(repo, tags);
		}
		tags.set(tag, {
			tag_name: tag,
			assets: [
				{
					name: assetName,
					size: zip.byteLength,
					browser_download_url: assetUrl,
				},
			],
		});
		return assetUrl;
	}

	async function webhook(
		handler: (r: Request) => Promise<Response>,
		payload: unknown,
		signature?: string,
	): Promise<Response> {
		const body = JSON.stringify(payload);
		const sig =
			signature ?? `sha256=${await hmacSha256Hex(WEBHOOK_SECRET, body)}`;
		return handler(
			req("/webhooks/github", {
				method: "POST",
				body,
				headers: {
					"content-type": "application/json",
					"x-github-event": "release",
					"x-hub-signature-256": sig,
				},
			}),
		);
	}

	function releasePayload(
		repo: string,
		tag: string,
		assetUrl: string,
		size: number,
	) {
		return {
			action: "published",
			release: {
				tag_name: tag,
				assets: [
					{
						name: "pkg.zip",
						size,
						browser_download_url: assetUrl,
					},
				],
			},
			// ast-grep-ignore: typescript-registered-long-form-token -- GitHub webhook payload field name (external contract)
			repository: { full_name: repo },
		};
	}

	it("syncs a registered repo on source/github, updates via webhook, then revokes", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 222, "erin");
		const repo = "erin/pkg";

		// v1.0.0 release asset
		const zipV1 = await packageZip("gh-pack", "1.0.0");
		registerRelease(github, repo, "v1.0.0", zipV1);

		const { packageId } = await createPackage(
			handler,
			cookie,
			"gh-pack",
			"1.0.0",
		);
		const sync = await handler(
			req(`/publisher/v1/packages/${packageId}/source/github`, {
				method: "POST",
				cookie,
				body: JSON.stringify({ repo, tag: "v1.0.0" }),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(sync.status).toBe(200);
		const synced = (await sync.json()) as { status: string; version: string };
		expect(synced.status).toBe("published");
		expect(synced.version).toBe("1.0.0");

		let detail = await handler(req("/catalog/v1/contents/gh-pack"));
		expect(detail.status).toBe(200);
		let entry = (await detail.json()) as {
			revision: number;
			creatorId?: string;
		};
		expect(entry.creatorId).toBe("github-222");
		expect(entry.revision).toBe(1);

		// Webhook for v1.1.0 -> update to revision 2
		const zipV2 = await packageZip("gh-pack", "1.1.0");
		const assetV2 = registerRelease(github, repo, "v1.1.0", zipV2);
		const hook = await webhook(
			handler,
			releasePayload(repo, "v1.1.0", assetV2, zipV2.byteLength),
		);
		expect(hook.status).toBe(204);

		detail = await handler(req("/catalog/v1/contents/gh-pack"));
		entry = (await detail.json()) as { revision: number; creatorId?: string };
		expect(entry.revision).toBe(2);
		const desc = await handler(req("/catalog/v1/contents/gh-pack/download"));
		const descBody = (await desc.json()) as { sha256: string };
		expect(descBody.sha256).toBe(await sha256Hex(zipV2));

		// Webhook redelivery of the same release is a no-op (still r2).
		const replay = await webhook(
			handler,
			releasePayload(repo, "v1.1.0", assetV2, zipV2.byteLength),
		);
		expect(replay.status).toBe(204);
		detail = await handler(req("/catalog/v1/contents/gh-pack"));
		entry = (await detail.json()) as { revision: number; creatorId?: string };
		expect(entry.revision).toBe(2);

		// Revoke -> 404
		const revoke = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(revoke.status).toBe(200);
		expect((await handler(req("/catalog/v1/contents/gh-pack"))).status).toBe(
			404,
		);
	});

	it("ignores webhooks for unregistered repos and non-release events", async () => {
		const { handler, github } = makeEnv();
		await login(handler, github, 223, "fred");
		const zip = await packageZip("other", "1.0.0");
		const asset = registerRelease(github, "someone/else", "v9.9.9", zip);
		const hook = await webhook(
			handler,
			releasePayload("someone/else", "v9.9.9", asset, zip.byteLength),
		);
		expect(hook.status).toBe(204);
		expect((await handler(req("/catalog/v1/contents/other"))).status).toBe(404);
	});
});

describe("rejections", () => {
	it("rejects a bad webhook signature", async () => {
		const { handler } = makeEnv();
		const response = await handler(
			req("/webhooks/github", {
				method: "POST",
				body: "{}",
				headers: {
					"content-type": "application/json",
					"x-github-event": "release",
					"x-hub-signature-256": "sha256=deadbeef",
				},
			}),
		);
		expect(response.status).toBe(401);
		expect(
			((await response.json()) as { error: { code: string } }).error.code,
		).toBe("invalid_signature");
	});

	it("rejects traversal / invalid ZIP uploads", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 333, "gina");
		const { packageId } = await createPackage(handler, cookie, "bad-pack");
		const evil = await buildZip([{ name: "../escape.txt", data: "x" }]);
		const response = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: evil,
			}),
		);
		expect(response.status).toBe(422);
		expect(
			((await response.json()) as { error: { code: string } }).error.code,
		).toBe("invalid_package");
	});

	it("rejects archives over the size limit", async () => {
		const { handler, github } = makeEnv({ maxArchiveBytes: 256 });
		const cookie = await login(handler, github, 334, "hank");
		const { packageId } = await createPackage(handler, cookie, "big-pack");
		const zip = await packageZip("big-pack", "1.0.0");
		// Pad beyond the tiny test limit.
		const padded = new Uint8Array(zip.byteLength + 512);
		padded.set(zip);
		const response = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: padded,
			}),
		);
		expect(response.status).toBe(422);
	});

	it("rejects publish without a validated archive", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 335, "ivan");
		const { packageId } = await createPackage(handler, cookie, "noarch");
		const response = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(response.status).toBe(422);
	});

	it("enforces contentId uniqueness across creators", async () => {
		const { handler, github } = makeEnv();
		const cookieA = await login(handler, github, 401, "alice");
		await publishZipFlow(handler, cookieA, "contested-id", "1.0.0");

		const cookieB = await login(handler, github, 402, "bob");
		const { packageId } = await createPackage(
			handler,
			cookieB,
			"contested-id",
			"1.0.0",
		);
		const zip = await packageZip("contested-id", "1.0.0");
		await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie: cookieB,
				body: zip,
			}),
		);
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie: cookieB,
			}),
		);
		expect(publish.status).toBe(409);
		expect(
			((await publish.json()) as { error: { code: string } }).error.code,
		).toBe("conflict");
	});

	it("rejects non-increasing semver on update", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 403, "carol");
		const { packageId } = await publishZipFlow(
			handler,
			cookie,
			"semver-pack",
			"2.0.0",
		);
		const downgrade = await packageZip("semver-pack", "1.0.0");
		await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: downgrade,
			}),
		);
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(409);
	});

	it("forbids non-owners and non-admins from moderation", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 501, "mallory");
		const mod = await handler(
			req("/publisher/v1/moderation/packages", { cookie }),
		);
		expect(mod.status).toBe(403);
	});

	it("lets admins list and force-revoke packages", async () => {
		const { handler, github } = makeEnv();
		const creator = await login(handler, github, 601, "creator1");
		const { packageId } = await publishZipFlow(
			handler,
			creator,
			"admin-target",
			"1.0.0",
		);

		const admin = await login(handler, github, ADMIN_ID, "admin1");
		const list = await handler(
			req("/publisher/v1/moderation/packages?status=published", {
				cookie: admin,
			}),
		);
		expect(list.status).toBe(200);
		const listBody = (await list.json()) as { total: number };
		expect(listBody.total).toBe(1);

		const force = await handler(
			req(`/publisher/v1/moderation/packages/${packageId}/revoke`, {
				method: "POST",
				cookie: admin,
			}),
		);
		expect(force.status).toBe(200);
		expect(
			(await handler(req("/catalog/v1/contents/admin-target"))).status,
		).toBe(404);
	});

	it("accepts reports on published content and lists them for admins", async () => {
		const { handler, github } = makeEnv();
		const creator = await login(handler, github, 701, "reporter-target");
		await publishZipFlow(handler, creator, "reportable", "1.0.0");
		const reporter = await login(handler, github, 702, "watcher");
		const report = await handler(
			req("/publisher/v1/reports", {
				method: "POST",
				cookie: reporter,
				body: JSON.stringify({
					contentId: "reportable",
					reason: "spam",
					detail: "repost",
				}),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(report.status).toBe(201);
		const admin = await login(handler, github, ADMIN_ID, "mod1");
		const reports = await handler(
			req("/publisher/v1/moderation/reports?status=open", { cookie: admin }),
		);
		expect(reports.status).toBe(200);
		const body = (await reports.json()) as {
			total: number;
			items: { contentId: string; reporterId: string }[];
		};
		expect(body.total).toBe(1);
		expect(body.items[0].contentId).toBe("reportable");
		expect(body.items[0].reporterId).toBe("github-702");
	});

	it("enforces the per-creator package quota", async () => {
		const { handler, github } = makeEnv({ maxPackagesPerCreator: 2 });
		const cookie = await login(handler, github, 801, "quota");
		await createPackage(handler, cookie, "q-one");
		await createPackage(handler, cookie, "q-two");
		const third = await handler(
			req("/publisher/v1/packages", {
				method: "POST",
				cookie,
				body: JSON.stringify({
					contentId: "q-three",
					version: "1.0.0",
					type: "plugin",
					title: "t",
					description: "d",
					platforms: ["after-effects"],
					license: { id: "MIT" },
				}),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(third.status).toBe(429);
	});
});

describe("manifest edge cases", () => {
	it("rejects a manifest whose contentId differs from the package", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 901, "zoe");
		const { packageId } = await createPackage(handler, cookie, "right-id");
		const zip = await packageZip("wrong-id", "1.0.0");
		const response = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zip,
			}),
		);
		expect(response.status).toBe(422);
	});

	it("rejects a zip without ty-plus.manifest.json", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 902, "yan");
		const { packageId } = await createPackage(handler, cookie, "nomanifest");
		const zip = await buildZip([{ name: "file.txt", data: "x" }]);
		const response = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zip,
			}),
		);
		expect(response.status).toBe(422);
	});

	it("rejects non-HTTPS license URLs in manifests and package creates", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 903, "xia");

		// Package-create license.url feeds the same public anchor surface.
		for (const url of ["javascript:alert(1)", "http://example.com/license"]) {
			const created = await handler(
				req("/publisher/v1/packages", {
					method: "POST",
					cookie,
					body: JSON.stringify({
						contentId: `lic-${url.length}`,
						version: "1.0.0",
						type: "plugin",
						title: "License check",
						description: "desc",
						platforms: ["after-effects"],
						license: { id: "MIT", url },
					}),
				}),
			);
			expect(created.status).toBe(400);
		}

		// The archive manifest is the license source that actually
		// projects into the catalog — same HTTPS-only rule at ingest.
		const { packageId } = await createPackage(handler, cookie, "lic-pack");
		for (const url of ["javascript:alert(1)", "http://example.com/license"]) {
			const zip = await packageZip("lic-pack", "1.0.0", {
				license: { id: "MIT", url },
			});
			const upload = await handler(
				req(`/publisher/v1/packages/${packageId}/archive`, {
					method: "PUT",
					cookie,
					body: zip,
				}),
			);
			expect(upload.status).toBe(422);
		}
		const zipOk = await packageZip("lic-pack", "1.0.0", {
			license: { id: "MIT", url: "https://example.com/license" },
		});
		const uploadOk = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zipOk,
			}),
		);
		expect(uploadOk.status).toBe(200);
	});
});

describe("unified catalog (official + community, Issue #1023)", () => {
	const OFFICIAL_BYTES = new TextEncoder().encode("official-payload");

	function officialEntry(
		contentId: string,
		sha256: string,
		overrides: Partial<CatalogEntry> = {},
	): CatalogEntry {
		return {
			contentId,
			revision: 1,
			type: "preset",
			title: `Official ${contentId}`,
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [
				{
					name: `${contentId}-official.zip`,
					size: OFFICIAL_BYTES.byteLength,
					sha256,
				},
			],
			publishedAt: "2026-01-01T00:00:00.000Z",
			...overrides,
		};
	}

	async function seedOfficial(
		officialCatalog: ReturnType<typeof createMemoryOfficialCatalog>,
		contentId: string,
	) {
		const sha256 = await sha256Hex(OFFICIAL_BYTES);
		officialCatalog.setEntries([officialEntry(contentId, sha256)]);
		officialCatalog.putAsset(
			`assets/${contentId}/r1/${contentId}-official.zip`,
			OFFICIAL_BYTES,
			{ sha256 },
		);
		return sha256;
	}

	it("serves official and community entries from one catalog set", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		const officialSha = await seedOfficial(officialCatalog, "official-look");
		const cookie = await login(handler, github, 111, "carol");
		const { sha256: communitySha } = await publishZipFlow(
			handler,
			cookie,
			"community-pack",
			"1.0.0",
		);

		const search = await handler(req("/catalog/v1/contents"));
		expect(search.status).toBe(200);
		const listing = (await search.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(listing.total).toBe(2);
		expect(listing.items.map((item) => item.contentId).sort()).toEqual([
			"community-pack",
			"official-look",
		]);

		// The shared filter contract applies across both planes.
		const filtered = await handler(req("/catalog/v1/contents?q=official"));
		const filteredBody = (await filtered.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(filteredBody.total).toBe(1);
		expect(filteredBody.items[0]?.contentId).toBe("official-look");

		// Official detail + download descriptor + verified asset bytes.
		const detail = await handler(req("/catalog/v1/contents/official-look"));
		expect(detail.status).toBe(200);
		const descriptor = await handler(
			req("/catalog/v1/contents/official-look/download"),
		);
		expect(descriptor.status).toBe(200);
		const desc = (await descriptor.json()) as {
			url: string;
			sha256: string;
		};
		expect(desc.sha256).toBe(officialSha);
		expect(desc.url.startsWith(`${ORIGIN}/assets/official-look/r1/`)).toBe(
			true,
		);
		const asset = await handler(req(new URL(desc.url).pathname));
		expect(asset.status).toBe(200);
		expect(await sha256Hex(new Uint8Array(await asset.arrayBuffer()))).toBe(
			officialSha,
		);

		// Community bytes still resolve through the community asset store.
		const communityAsset = await handler(
			req("/assets/community-pack/r1/community-pack-r1.zip"),
		);
		expect(communityAsset.status).toBe(200);
		expect(
			await sha256Hex(new Uint8Array(await communityAsset.arrayBuffer())),
		).toBe(communitySha);
	});

	it("merges both planes with contract order, paging, total, and filters", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		const sha = await sha256Hex(OFFICIAL_BYTES);
		// Two official entries bracket the community pair on publishedAt:
		// off-new (2026-07) > com-* (2026-06, contentId asc) > off-old (2026-05).
		officialCatalog.setEntries([
			officialEntry("off-new", sha, {
				publishedAt: "2026-07-01T00:00:00.000Z",
				category: "looks",
				tags: ["film"],
			}),
			officialEntry("off-old", sha, {
				publishedAt: "2026-05-01T00:00:00.000Z",
				platforms: ["illustrator"],
			}),
		]);
		const cookie = await login(handler, github, 112, "frank");
		await publishZipFlow(handler, cookie, "com-a", "1.0.0");
		await publishZipFlow(handler, cookie, "com-b", "1.0.0");

		const search = await handler(req("/catalog/v1/contents"));
		expect(search.status).toBe(200);
		const listing = (await search.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(listing.total).toBe(4);
		expect(listing.items.map((item) => item.contentId)).toEqual([
			"off-new",
			"com-a",
			"com-b",
			"off-old",
		]);

		// Paging applies to the merged set, not per plane.
		const page = await handler(req("/catalog/v1/contents?limit=2&offset=1"));
		const pageBody = (await page.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(pageBody.total).toBe(4);
		expect(pageBody.items.map((item) => item.contentId)).toEqual([
			"com-a",
			"com-b",
		]);

		// Filters see both planes through the same contract.
		for (const [query, expected] of [
			["category=looks", ["off-new"]],
			["q=official", ["off-new", "off-old"]],
			["platform=illustrator", ["off-old"]],
			["tag=film", ["off-new"]],
		] as const) {
			const filtered = await handler(req(`/catalog/v1/contents?${query}`));
			const body = (await filtered.json()) as {
				total: number;
				items: { contentId: string }[];
			};
			expect(body.total, query).toBe(expected.length);
			expect(
				body.items.map((item) => item.contentId),
				query,
			).toEqual(expected);
		}
	});

	it("serves the official entry when a legacy community contentId collides", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		const cookie = await login(handler, github, 113, "gina");
		// The community package publishes FIRST; the official plane then
		// gains the same contentId (Git-managed content can appear later).
		await publishZipFlow(handler, cookie, "dupe-id", "1.0.0");
		const sha = await sha256Hex(OFFICIAL_BYTES);
		officialCatalog.setEntries([
			officialEntry("dupe-id", sha, {
				publishedAt: "2026-07-01T00:00:00.000Z",
			}),
		]);
		officialCatalog.putAsset(
			"assets/dupe-id/r1/dupe-id-official.zip",
			OFFICIAL_BYTES,
			{ sha256: sha },
		);

		const detail = await handler(req("/catalog/v1/contents/dupe-id"));
		expect(detail.status).toBe(200);
		const entry = (await detail.json()) as {
			author: { name: string };
			creatorId?: string;
		};
		// Official wins: community bytes are never served under an
		// official contentId.
		expect(entry.author.name).toBe("ty-plus");
		expect(entry.creatorId).toBeUndefined();

		const search = await handler(req("/catalog/v1/contents"));
		const listing = (await search.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(listing.total).toBe(1);
		expect(listing.items[0]?.contentId).toBe("dupe-id");
	});

	it("fails closed when official asset bytes do not match the declared sha256", async () => {
		const { handler, officialCatalog } = makeEnv();
		const declaredSha = await sha256Hex(OFFICIAL_BYTES);
		const tampered = new TextEncoder().encode("tampered-payload");
		officialCatalog.setEntries([officialEntry("tampered-look", declaredSha)]);
		// Manifest declares the honest digest; the bytes served upstream
		// do not hash to it — the shared fail-closed check must 500.
		officialCatalog.putAsset(
			"assets/tampered-look/r1/tampered-look-official.zip",
			tampered,
			{ sha256: declaredSha },
		);

		const descriptor = await handler(
			req("/catalog/v1/contents/tampered-look/download"),
		);
		expect(descriptor.status).toBe(200);
		const desc = (await descriptor.json()) as { url: string };
		const asset = await handler(req(new URL(desc.url).pathname));
		expect(asset.status).toBe(500);
		const body = (await asset.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("internal_error");
	});

	it("fails publish closed with 503 when the official reservation cannot be verified", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		officialCatalog.setFailure(
			new CatalogUnavailableError("official catalog upstream is down"),
		);
		const cookie = await login(handler, github, 556, "publisher");
		const { packageId } = await createPackage(
			handler,
			cookie,
			"unverifiable-id",
		);
		const zip = await packageZip("unverifiable-id", "1.0.0");
		const upload = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zip,
			}),
		);
		expect(upload.status).toBe(200);
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		// An unverifiable reservation is an outage, not a publish.
		expect(publish.status).toBe(503);
		expect(
			((await publish.json()) as { error: { code: string } }).error.code,
		).toBe("service_unavailable");
	});

	it("fails closed with 503 when the official plane is unreachable", async () => {
		const { handler, officialCatalog } = makeEnv();
		officialCatalog.setFailure(
			new CatalogUnavailableError("official catalog upstream is down"),
		);
		const response = await handler(req("/catalog/v1/contents"));
		expect(response.status).toBe(503);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("service_unavailable");
	});

	it("rejects publishing a community package over an official contentId", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		await seedOfficial(officialCatalog, "reserved-look");
		const cookie = await login(handler, github, 555, "publisher");
		const { packageId } = await createPackage(handler, cookie, "reserved-look");
		const zip = await packageZip("reserved-look", "1.0.0");
		const upload = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zip,
			}),
		);
		expect(upload.status).toBe(200);
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(409);
		expect(
			((await publish.json()) as { error: { code: string } }).error.code,
		).toBe("conflict");
	});

	it("accepts reports against official catalog entries", async () => {
		const { handler, github, officialCatalog } = makeEnv();
		await seedOfficial(officialCatalog, "reportable-official");
		const reporter = await login(handler, github, 777, "watcher");
		const report = await handler(
			req("/publisher/v1/reports", {
				method: "POST",
				cookie: reporter,
				body: JSON.stringify({
					contentId: "reportable-official",
					reason: "spam",
					detail: "repost",
				}),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(report.status).toBe(201);
	});
});

/* ------------------------------------------------------------------ */
/* Archive lifecycle fault injection (Issue #1030)                     */
/* ------------------------------------------------------------------ */

type AssetOp = "head" | "get" | "put" | "delete";

interface AssetFault {
	armed: boolean;
	match: (op: AssetOp, key: string) => boolean;
}

/** Wrap a CatalogAssetStore so matching operations reject while armed. */
function faultyAssetStore(
	inner: CatalogAssetStore,
	fault: AssetFault,
): CatalogAssetStore {
	const guard = <T>(
		op: AssetOp,
		key: string,
		fn: () => Promise<T>,
	): Promise<T> =>
		fault.armed && fault.match(op, key)
			? Promise.reject(new Error(`injected asset ${op} failure: ${key}`))
			: fn();
	return {
		head: (key) => guard("head", key, () => inner.head(key)),
		get: (key) => guard("get", key, () => inner.get(key)),
		put: (key, body, meta) =>
			guard("put", key, () => inner.put(key, body, meta)),
		delete: (key) => guard("delete", key, () => inner.delete(key)),
	};
}

interface SqlFault {
	armed: boolean;
	match: (sql: string) => boolean;
}

/** Wrap a SqlExecutor so statements whose SQL matches reject while armed. */
function faultySqlExecutor(inner: SqlExecutor, fault: SqlFault): SqlExecutor {
	const wrap = (stmt: SqlStatement, sql: string): SqlStatement => ({
		bind(...values) {
			return wrap(stmt.bind(...values), sql);
		},
		first: <T>() =>
			fault.armed && fault.match(sql)
				? Promise.reject(new Error(`injected D1 failure: ${sql}`))
				: stmt.first<T>(),
		all: <T>() =>
			fault.armed && fault.match(sql)
				? Promise.reject(new Error(`injected D1 failure: ${sql}`))
				: stmt.all<T>(),
		run: () =>
			fault.armed && fault.match(sql)
				? Promise.reject(new Error(`injected D1 failure: ${sql}`))
				: stmt.run(),
	});
	return {
		prepare: (sql) => wrap(inner.prepare(sql), sql),
		// Batch commits bypass `prepare`; apply the same fault to any
		// operation inside so injected failures still land (Issue #1210).
		...(inner.batch
			? {
					batch: async (operations: readonly SqlBatchOperation[]) => {
						const hit = operations.find((operation) =>
							fault.match(operation.sql),
						);
						if (fault.armed && hit) {
							throw new Error(`injected D1 failure: ${hit.sql}`);
						}
						return inner.batch!(operations);
					},
				}
			: {}),
	};
}

const stagingKeyFor = (packageId: string) =>
	`staging/packages/${packageId}/archive.zip`;
const assetKeyFor = (contentId: string, revision: number) =>
	`assets/${contentId}/r${revision}/${contentId}-r${revision}.zip`;

async function stageZip(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	packageId: string,
	contentId: string,
	version: string,
): Promise<Uint8Array> {
	const zip = await packageZip(contentId, version);
	const upload = await handler(
		req(`/publisher/v1/packages/${packageId}/archive`, {
			method: "PUT",
			cookie,
			body: zip,
		}),
	);
	expect(upload.status).toBe(200);
	return zip;
}

async function catalogRevision(
	handler: (r: Request) => Promise<Response>,
	contentId: string,
): Promise<number> {
	const detail = await handler(req(`/catalog/v1/contents/${contentId}`));
	expect(detail.status).toBe(200);
	return ((await detail.json()) as { revision: number }).revision;
}

async function descriptorSha256(
	handler: (r: Request) => Promise<Response>,
	contentId: string,
): Promise<string> {
	const descriptor = await handler(
		req(`/catalog/v1/contents/${contentId}/download`),
	);
	expect(descriptor.status).toBe(200);
	return ((await descriptor.json()) as { sha256: string }).sha256;
}

async function servedAssetSha256(
	handler: (r: Request) => Promise<Response>,
	contentId: string,
	revision: number,
): Promise<string> {
	const asset = await handler(
		req(`/assets/${contentId}/r${revision}/${contentId}-r${revision}.zip`),
	);
	expect(asset.status).toBe(200);
	return sha256Hex(new Uint8Array(await asset.arrayBuffer()));
}

describe("archive lifecycle fault injection (Issue #1030)", () => {
	it("keeps the previous revision servable when the D1 publish commit fails, then retries", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		const sqlFault: SqlFault = { armed: false, match: () => false };
		const { handler, github } = makeEnv({
			assets,
			wrapSql: (executor) => faultySqlExecutor(executor, sqlFault),
		});
		const cookie = await login(handler, github, 1101, "ava");
		const { packageId, sha256: v1Sha } = await publishZipFlow(
			handler,
			cookie,
			"steady-pack",
			"1.0.0",
		);

		const zipV2 = await stageZip(
			handler,
			cookie,
			packageId,
			"steady-pack",
			"1.1.0",
		);
		const v2Sha = await sha256Hex(zipV2);

		// Staging a candidate must not demote the live projection.
		expect(await catalogRevision(handler, "steady-pack")).toBe(1);

		// Fail the D1 commit only. Since #1036 the publish commit is a
		// conditional UPDATE (state_version guard) rather than the 0002
		// UPSERT, so match both statement shapes.
		sqlFault.armed = true;
		sqlFault.match = (sql) =>
			sql.includes("INSERT INTO packages") ||
			sql.includes("UPDATE packages SET");
		const failed = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(failed.status).toBe(500);
		sqlFault.armed = false;

		// Search / descriptor / asset fetches all still serve revision 1.
		expect(await catalogRevision(handler, "steady-pack")).toBe(1);
		expect(await descriptorSha256(handler, "steady-pack")).toBe(v1Sha);
		expect(await servedAssetSha256(handler, "steady-pack", 1)).toBe(v1Sha);
		// The staging candidate is retained for retry; the uncommitted
		// published object was removed best-effort.
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(true);
		expect(bucket.objects.has(assetKeyFor("steady-pack", 2))).toBe(false);

		// Retry commits the next allocated revision (revisions are unique,
		// not dense — the failed attempt consumed r2) and reclaims staging
		// + the old object.
		const retry = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(retry.status).toBe(200);
		expect(
			((await retry.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("complete");
		expect(await catalogRevision(handler, "steady-pack")).toBe(3);
		expect(await descriptorSha256(handler, "steady-pack")).toBe(v2Sha);
		expect(await servedAssetSha256(handler, "steady-pack", 3)).toBe(v2Sha);
		expect(bucket.objects.has(assetKeyFor("steady-pack", 1))).toBe(false);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(false);
		expect(bucket.objects.has(assetKeyFor("steady-pack", 3))).toBe(true);
	});

	it("keeps the live revision when the published-asset put fails", async () => {
		const bucket = createMemoryR2Bucket();
		const assetFault: AssetFault = { armed: false, match: () => false };
		const assets = faultyAssetStore(createR2AssetStore(bucket), assetFault);
		const { handler, github } = makeEnv({ assets });
		const cookie = await login(handler, github, 1102, "ben");
		const { packageId, sha256: v1Sha } = await publishZipFlow(
			handler,
			cookie,
			"put-fail-pack",
			"1.0.0",
		);
		const zipV2 = await stageZip(
			handler,
			cookie,
			packageId,
			"put-fail-pack",
			"1.1.0",
		);
		const v2Sha = await sha256Hex(zipV2);

		assetFault.armed = true;
		assetFault.match = (op, key) => op === "put" && key.startsWith("assets/");
		const failed = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(failed.status).toBe(500);
		assetFault.armed = false;

		expect(await catalogRevision(handler, "put-fail-pack")).toBe(1);
		expect(await descriptorSha256(handler, "put-fail-pack")).toBe(v1Sha);
		expect(await servedAssetSha256(handler, "put-fail-pack", 1)).toBe(v1Sha);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(true);
		expect(bucket.objects.has(assetKeyFor("put-fail-pack", 2))).toBe(false);

		const retry = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(retry.status).toBe(200);
		expect(await descriptorSha256(handler, "put-fail-pack")).toBe(v2Sha);
	});

	it("rejects a non-increasing candidate without disturbing the live revision", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 1103, "cid");
		const { packageId, sha256: liveSha } = await publishZipFlow(
			handler,
			cookie,
			"semver-guard-pack",
			"2.0.0",
		);
		await stageZip(handler, cookie, packageId, "semver-guard-pack", "1.0.0");
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(409);
		expect(await catalogRevision(handler, "semver-guard-pack")).toBe(1);
		expect(await descriptorSha256(handler, "semver-guard-pack")).toBe(liveSha);
	});

	it("reports incomplete cleanup on delete failure and reclaims orphans on revoke", async () => {
		const bucket = createMemoryR2Bucket();
		const assetFault: AssetFault = { armed: false, match: () => false };
		const assets = faultyAssetStore(createR2AssetStore(bucket), assetFault);
		const { handler, github } = makeEnv({ assets });
		const cookie = await login(handler, github, 1104, "dee");
		const { packageId } = await publishZipFlow(
			handler,
			cookie,
			"gc-pack",
			"1.0.0",
		);
		await stageZip(handler, cookie, packageId, "gc-pack", "1.1.0");

		// Post-commit deletes all fail: the publish still commits and the
		// response must not claim a clean cleanup.
		assetFault.armed = true;
		assetFault.match = (op) => op === "delete";
		const publish = await handler(
			req(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie,
			}),
		);
		expect(publish.status).toBe(200);
		expect(
			((await publish.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("incomplete");
		assetFault.armed = false;
		expect(await catalogRevision(handler, "gc-pack")).toBe(2);
		expect(bucket.objects.has(assetKeyFor("gc-pack", 1))).toBe(true);
		expect(bucket.objects.has(assetKeyFor("gc-pack", 2))).toBe(true);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(true);

		// Revoke runs the deterministic sweep over staging + every revision.
		const revoke = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(revoke.status).toBe(200);
		expect(
			((await revoke.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("complete");
		expect((await handler(req("/catalog/v1/contents/gc-pack"))).status).toBe(
			404,
		);
		expect(
			[...bucket.objects.keys()].filter((key) => key.includes("gc-pack")),
		).toEqual([]);
	});

	it("blocks access immediately on revoke and retries physical deletion on re-revoke", async () => {
		const bucket = createMemoryR2Bucket();
		const assetFault: AssetFault = { armed: false, match: () => false };
		const assets = faultyAssetStore(createR2AssetStore(bucket), assetFault);
		const { handler, github } = makeEnv({ assets });
		const cookie = await login(handler, github, 1105, "eve");
		const { packageId, sha256: liveSha } = await publishZipFlow(
			handler,
			cookie,
			"revoke-retry-pack",
			"1.0.0",
		);

		assetFault.armed = true;
		assetFault.match = (op) => op === "delete";
		const first = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(first.status).toBe(200);
		expect(
			((await first.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("incomplete");
		assetFault.armed = false;

		// Access is blocked by the status flip even though objects remain.
		expect(
			(await handler(req("/catalog/v1/contents/revoke-retry-pack"))).status,
		).toBe(404);
		expect(
			(await handler(req("/catalog/v1/contents/revoke-retry-pack/download")))
				.status,
		).toBe(404);
		expect(
			(
				await handler(
					req("/assets/revoke-retry-pack/r1/revoke-retry-pack-r1.zip"),
				)
			).status,
		).toBe(404);
		expect(liveSha).not.toBe("");
		expect(bucket.objects.has(assetKeyFor("revoke-retry-pack", 1))).toBe(true);

		// Re-revoke is the retry path: same deterministic keys, now deleted.
		const second = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(second.status).toBe(200);
		expect(
			((await second.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("complete");
		expect(
			[...bucket.objects.keys()].filter((key) =>
				key.includes("revoke-retry-pack"),
			),
		).toEqual([]);
	});

	it("collects a staged-but-unpublished candidate on revoke", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		const { handler, github } = makeEnv({ assets });
		const cookie = await login(handler, github, 1106, "fay");
		const { packageId } = await publishZipFlow(
			handler,
			cookie,
			"staged-revoke-pack",
			"1.0.0",
		);
		await stageZip(handler, cookie, packageId, "staged-revoke-pack", "1.1.0");
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(true);

		const revoke = await handler(
			req(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie,
			}),
		);
		expect(revoke.status).toBe(200);
		expect(
			((await revoke.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("complete");
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(false);
		expect(bucket.objects.has(assetKeyFor("staged-revoke-pack", 1))).toBe(
			false,
		);
		expect(
			(await handler(req("/catalog/v1/contents/staged-revoke-pack"))).status,
		).toBe(404);
	});

	it("keeps the live GitHub-release revision when the sync download fails", async () => {
		const { handler, github } = makeEnv();
		const cookie = await login(handler, github, 1107, "gus");
		const repo = "gus/rel";
		const zipV1 = await packageZip("gh-fail-pack", "1.0.0");
		const v1Sha = await sha256Hex(zipV1);
		const urlV1 = `https://github.com/${repo}/releases/download/v1.0.0/pkg.zip`;
		github.assets.set(urlV1, zipV1);
		github.releases.set(
			repo,
			new Map([
				[
					"v1.0.0",
					{
						tag_name: "v1.0.0",
						assets: [
							{
								name: "pkg.zip",
								size: zipV1.byteLength,
								browser_download_url: urlV1,
							},
						],
					},
				],
			]),
		);
		const { packageId } = await createPackage(
			handler,
			cookie,
			"gh-fail-pack",
			"1.0.0",
		);
		const sync = await handler(
			req(`/publisher/v1/packages/${packageId}/source/github`, {
				method: "POST",
				cookie,
				body: JSON.stringify({ repo, tag: "v1.0.0" }),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(sync.status).toBe(200);
		expect(await catalogRevision(handler, "gh-fail-pack")).toBe(1);

		// v1.1.0 release exists but its asset bytes cannot be downloaded.
		const zipV2 = await packageZip("gh-fail-pack", "1.1.0");
		const urlV2 = `https://github.com/${repo}/releases/download/v1.1.0/pkg.zip`;
		github.releases.get(repo)?.set("v1.1.0", {
			tag_name: "v1.1.0",
			assets: [
				{
					name: "pkg.zip",
					size: zipV2.byteLength,
					browser_download_url: urlV2,
				},
			],
		});
		const payload = JSON.stringify({
			action: "published",
			release: {
				tag_name: "v1.1.0",
				assets: [
					{
						name: "pkg.zip",
						size: zipV2.byteLength,
						browser_download_url: urlV2,
					},
				],
			},
			// ast-grep-ignore: typescript-registered-long-form-token -- GitHub webhook payload field name (external contract)
			repository: { full_name: repo },
		});
		const signature = `sha256=${await hmacSha256Hex(WEBHOOK_SECRET, payload)}`;
		const hook = await handler(
			req("/webhooks/github", {
				method: "POST",
				body: payload,
				headers: {
					"content-type": "application/json",
					"x-github-event": "release",
					"x-hub-signature-256": signature,
				},
			}),
		);
		expect(hook.status).toBe(502);

		// The failed update left revision 1 fully servable.
		expect(await catalogRevision(handler, "gh-fail-pack")).toBe(1);
		expect(await descriptorSha256(handler, "gh-fail-pack")).toBe(v1Sha);
		expect(await servedAssetSha256(handler, "gh-fail-pack", 1)).toBe(v1Sha);
	});
});

/* ------------------------------------------------------------------ */
/* Concurrent publish / revoke (Issue #1036)                           */
/* ------------------------------------------------------------------ */

interface SqlGate {
	executor: SqlExecutor;
	/** Arm the gate: matching statements block until `open()`. */
	hold(): void;
	/** Release blocked statements and disarm the gate. */
	open(): void;
	/** Resolves once at least `n` gated statements are parked. */
	waitFor(n: number): Promise<void>;
}

type SqlGateMatch = (sql: string, values: unknown[]) => boolean;

/**
 * Deterministic interleaving seam: statements whose SQL text AND bound
 * values match are held at the executor until `open()`. Lets a test
 * park requests exactly at their D1 commits while other requests run —
 * the same serialization D1 gives concurrent Workers.
 */
function sqlGate(inner: SqlExecutor, match: SqlGateMatch): SqlGate {
	let gatePromise: Promise<void> | null = null;
	let release: (() => void) | null = null;
	let waiters = 0;
	const waitTargets: { n: number; resolve: () => void }[] = [];
	const notify = () => {
		for (let i = waitTargets.length - 1; i >= 0; i -= 1) {
			if (waiters >= waitTargets[i].n) {
				waitTargets[i].resolve();
				waitTargets.splice(i, 1);
			}
		}
	};
	const wrap = (
		stmt: SqlStatement,
		sql: string,
		bound: unknown[] = [],
	): SqlStatement => {
		const gated = async () => {
			if (gatePromise && match(sql, bound)) {
				waiters += 1;
				notify();
				await gatePromise;
			}
		};
		return {
			bind(...values) {
				return wrap(stmt.bind(...values), sql, values);
			},
			first: async <T>() => {
				await gated();
				return stmt.first<T>();
			},
			all: async <T>() => {
				await gated();
				return stmt.all<T>();
			},
			run: async () => {
				await gated();
				return stmt.run();
			},
		};
	};
	return {
		executor: {
			prepare: (sql) => wrap(inner.prepare(sql), sql),
			// Batch commits bypass `prepare`; gate them as one unit so
			// interleaving tests still park atomic writes deterministically.
			...(inner.batch
				? {
						batch: async (operations: readonly SqlBatchOperation[]) => {
							if (
								gatePromise &&
								operations.some((operation) =>
									match(operation.sql, operation.values),
								)
							) {
								waiters += 1;
								notify();
								await gatePromise;
							}
							return inner.batch!(operations);
						},
					}
				: {}),
		},
		hold() {
			gatePromise ??= new Promise<void>((resolve) => {
				release = resolve;
			});
		},
		open() {
			release?.();
			gatePromise = null;
			release = null;
		},
		waitFor(n: number) {
			if (waiters >= n) {
				return Promise.resolve();
			}
			return new Promise<void>((resolve) => {
				waitTargets.push({ n, resolve });
			});
		},
	};
}

/** Matches the publish commit: guarded UPDATE writing status='published'. */
const isPublishCommit = (sql: string, values: unknown[]) =>
	sql.startsWith("UPDATE packages SET") && values[3] === "published";

/** Matches the terminal revoke flip. */
const isRevokeFlip = (sql: string) => sql.includes("status = 'revoked'");

/** Invoke `onStatement` after each matching statement completes. */
function tapSql(
	inner: SqlExecutor,
	match: SqlGateMatch,
	onStatement: () => void,
): SqlExecutor {
	const wrap = (
		stmt: SqlStatement,
		sql: string,
		bound: unknown[] = [],
	): SqlStatement => ({
		bind(...values) {
			return wrap(stmt.bind(...values), sql, values);
		},
		first: async <T>() => {
			const row = await stmt.first<T>();
			if (match(sql, bound)) onStatement();
			return row;
		},
		all: async <T>() => {
			const rows = await stmt.all<T>();
			if (match(sql, bound)) onStatement();
			return rows;
		},
		run: async () => {
			const result = await stmt.run();
			if (match(sql, bound)) onStatement();
			return result;
		},
	});
	return {
		prepare: (sql) => wrap(inner.prepare(sql), sql),
		...(inner.batch
			? {
					batch: async (operations: readonly SqlBatchOperation[]) => {
						const results = await inner.batch!(operations);
						for (const operation of operations) {
							if (match(operation.sql, operation.values)) onStatement();
						}
						return results;
					},
				}
			: {}),
	};
}

function publishRequest(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	packageId: string,
): Promise<Response> {
	return handler(
		req(`/publisher/v1/packages/${packageId}/publish`, {
			method: "POST",
			cookie,
		}),
	);
}

function revokeRequest(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	packageId: string,
): Promise<Response> {
	return handler(
		req(`/publisher/v1/packages/${packageId}/revoke`, {
			method: "POST",
			cookie,
		}),
	);
}

describe("concurrent publish / revoke (Issue #1036)", () => {
	it("serializes two publishes of the same package with different candidates", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		let gate: SqlGate | undefined;
		const { handler, github, packages } = makeEnv({
			assets,
			wrapSql: (executor) => {
				gate = sqlGate(executor, isPublishCommit);
				return gate.executor;
			},
		});
		const cookie = await login(handler, github, 1201, "hal");
		const { packageId } = await createPackage(
			handler,
			cookie,
			"race-same-pack",
			"1.0.0",
		);
		const zipV1 = await stageZip(
			handler,
			cookie,
			packageId,
			"race-same-pack",
			"1.0.0",
		);
		const zipV2 = await packageZip("race-same-pack", "1.1.0");

		gate?.hold();
		// p1 reads the v1 staging object, allocates r1, writes its object,
		// then parks at the conditional commit.
		const p1 = publishRequest(handler, cookie, packageId);
		await gate?.waitFor(1);
		// A newer candidate lands while p1 is in flight: staging is
		// overwritten and the draft row's state_version moves.
		const uploadV2 = await handler(
			req(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie,
				body: zipV2,
			}),
		);
		expect(uploadV2.status).toBe(200);
		// p2 reads the v2 candidate and also parks at the commit.
		const p2 = publishRequest(handler, cookie, packageId);
		await gate?.waitFor(2);
		gate?.open();
		const [r1, r2] = await Promise.all([p1, p2]);
		// p1's snapshot is stale (the v2 ingest bumped state_version), so
		// only p2 commits — the newer candidate wins.
		expect(r1.status).toBe(409);
		expect(r2.status).toBe(200);

		// Exactly one publish committed: the newer candidate at the next
		// revision; the loser's object and ownership claim are gone.
		const row = (await packages.getPackageRow(packageId)) as PackageRow | null;
		expect(row?.status).toBe("published");
		expect(row?.revision).toBe(2);
		expect(await catalogRevision(handler, "race-same-pack")).toBe(2);
		expect(await descriptorSha256(handler, "race-same-pack")).toBe(
			await sha256Hex(zipV2),
		);
		expect(await servedAssetSha256(handler, "race-same-pack", 2)).toBe(
			await sha256Hex(zipV2),
		);
		expect(bucket.objects.has(assetKeyFor("race-same-pack", 1))).toBe(false);
		expect(bucket.objects.has(assetKeyFor("race-same-pack", 2))).toBe(true);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(false);
		expect(await packages.listPackageAssetKeys(packageId)).toEqual([
			assetKeyFor("race-same-pack", 2),
		]);
		expect(zipV1.byteLength).toBeGreaterThan(0);
	});

	it("lets exactly one of two packages publishing the same contentId win", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		let gate: SqlGate | undefined;
		const { handler, github, packages } = makeEnv({
			assets,
			wrapSql: (executor) => {
				gate = sqlGate(executor, isPublishCommit);
				return gate.executor;
			},
		});
		const cookieA = await login(handler, github, 1202, "ivy");
		const cookieB = await login(handler, github, 1203, "jack");
		const { packageId: pkgA } = await createPackage(
			handler,
			cookieA,
			"duel-id",
			"1.0.0",
		);
		const { packageId: pkgB } = await createPackage(
			handler,
			cookieB,
			"duel-id",
			"1.0.0",
		);
		const zipA = await stageZip(handler, cookieA, pkgA, "duel-id", "1.0.0");
		const zipB = await stageZip(handler, cookieB, pkgB, "duel-id", "2.0.0");
		const shaA = await sha256Hex(zipA);
		const shaB = await sha256Hex(zipB);

		gate?.hold();
		const pubA = publishRequest(handler, cookieA, pkgA);
		await gate?.waitFor(1);
		// B runs its whole publish while A is parked at the commit: it
		// allocates a distinct revision and hits the same gate.
		const pubB = publishRequest(handler, cookieB, pkgB);
		await gate?.waitFor(2);
		gate?.open();
		const [resA, resB] = await Promise.all([pubA, pubB]);
		// A awaited the gate first, so its commit lands first; B's
		// conditional UPDATE then violates the published-contentId
		// UNIQUE index and is reported as a conflict.
		expect(resA.status).toBe(200);
		expect(resB.status).toBe(409);

		const rowA = (await packages.getPackageRow(pkgA)) as PackageRow | null;
		const rowB = (await packages.getPackageRow(pkgB)) as PackageRow | null;
		expect(rowA?.status).toBe("published");
		expect(rowB?.status).toBe("draft");
		expect(await catalogRevision(handler, "duel-id")).toBe(1);
		expect(await descriptorSha256(handler, "duel-id")).toBe(shaA);
		expect(await servedAssetSha256(handler, "duel-id", 1)).toBe(shaA);
		// The loser's operation-scoped object and claim are reclaimed;
		// the winner's are intact.
		expect(bucket.objects.has(assetKeyFor("duel-id", 2))).toBe(false);
		expect(bucket.objects.has(assetKeyFor("duel-id", 1))).toBe(true);
		expect(await packages.listPackageAssetKeys(pkgA)).toEqual([
			assetKeyFor("duel-id", 1),
		]);
		expect(await packages.listPackageAssetKeys(pkgB)).toEqual([]);
		expect(shaB).not.toBe(shaA);
	});

	it("never lets an in-flight publish overwrite a concurrent revoke", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		let gate: SqlGate | undefined;
		const { handler, github, packages } = makeEnv({
			assets,
			wrapSql: (executor) => {
				gate = sqlGate(executor, isPublishCommit);
				return gate.executor;
			},
		});
		const cookie = await login(handler, github, 1204, "kate");
		const { packageId, sha256: v1Sha } = await publishZipFlow(
			handler,
			cookie,
			"revoke-race-pack",
			"1.0.0",
		);
		await stageZip(handler, cookie, packageId, "revoke-race-pack", "1.1.0");

		gate?.hold();
		// Publish parks at its commit with r2 registered + object written.
		const pub = publishRequest(handler, cookie, packageId);
		await gate?.waitFor(1);
		// Revoke lands first: terminal flip + ownership-scoped sweep.
		const rev = await revokeRequest(handler, cookie, packageId);
		expect(rev.status).toBe(200);
		gate?.open();
		const pubResult = await pub;
		expect(pubResult.status).toBe(409);

		const row = (await packages.getPackageRow(packageId)) as PackageRow | null;
		expect(row?.status).toBe("revoked");
		expect(
			(await handler(req("/catalog/v1/contents/revoke-race-pack"))).status,
		).toBe(404);
		expect(
			[...bucket.objects.keys()].filter((key) =>
				key.includes("revoke-race-pack"),
			),
		).toEqual([]);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(false);
		expect(await packages.listPackageAssetKeys(packageId)).toEqual([]);
		expect(v1Sha).not.toBe("");
	});

	it("lets a committed publish be revoked immediately afterwards", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		let gate: SqlGate | undefined;
		const { handler, github } = makeEnv({
			assets,
			wrapSql: (executor) => {
				gate = sqlGate(executor, isRevokeFlip);
				return gate.executor;
			},
		});
		const cookie = await login(handler, github, 1205, "liam");
		const { packageId } = await publishZipFlow(
			handler,
			cookie,
			"publish-then-revoke",
			"1.0.0",
		);
		await stageZip(handler, cookie, packageId, "publish-then-revoke", "1.1.0");

		// Publish commits r2 first (ungated), then revoke parks at the
		// status flip until released.
		const pub = await publishRequest(handler, cookie, packageId);
		expect(pub.status).toBe(200);
		expect(await catalogRevision(handler, "publish-then-revoke")).toBe(2);

		gate?.hold();
		const revPromise = revokeRequest(handler, cookie, packageId);
		await gate?.waitFor(1);
		gate?.open();
		const rev = await revPromise;
		expect(rev.status).toBe(200);

		// Revoke wins the terminal state and collects every revision the
		// package owned, including the just-committed r2.
		expect(
			(await handler(req("/catalog/v1/contents/publish-then-revoke"))).status,
		).toBe(404);
		expect(
			[...bucket.objects.keys()].filter((key) =>
				key.includes("publish-then-revoke"),
			),
		).toEqual([]);
	});

	it("keeps another package's in-flight publish objects out of a revoked row's retry sweep", async () => {
		const bucket = createMemoryR2Bucket();
		const assets = createR2AssetStore(bucket);
		let gate: SqlGate | undefined;
		const { handler, github, packages } = makeEnv({
			assets,
			wrapSql: (executor) => {
				gate = sqlGate(executor, isPublishCommit);
				return gate.executor;
			},
		});
		const cookieA = await login(handler, github, 1206, "mia");
		const cookieB = await login(handler, github, 1207, "noah");
		// Package A publishes r1 for the contentId, then is revoked.
		const { packageId: pkgA } = await createPackage(
			handler,
			cookieA,
			"handover-id",
			"1.0.0",
		);
		await stageZip(handler, cookieA, pkgA, "handover-id", "1.0.0");
		expect((await publishRequest(handler, cookieA, pkgA)).status).toBe(200);
		expect((await revokeRequest(handler, cookieA, pkgA)).status).toBe(200);
		expect(bucket.objects.has(assetKeyFor("handover-id", 1))).toBe(false);

		// Package B publishes the same contentId: r2, parked at commit.
		const { packageId: pkgB } = await createPackage(
			handler,
			cookieB,
			"handover-id",
			"1.0.0",
		);
		const zipB = await stageZip(handler, cookieB, pkgB, "handover-id", "2.0.0");
		gate?.hold();
		const pubB = publishRequest(handler, cookieB, pkgB);
		await gate?.waitFor(1);
		// A's revoke retry runs its sweep while B's r2 object exists but
		// is not yet committed. The old revision+1 guess would have
		// deleted it; the ownership registry must not.
		const retryA = await revokeRequest(handler, cookieA, pkgA);
		expect(retryA.status).toBe(200);
		expect(bucket.objects.has(assetKeyFor("handover-id", 2))).toBe(true);
		expect(await packages.listPackageAssetKeys(pkgB)).toEqual([
			assetKeyFor("handover-id", 2),
		]);

		gate?.open();
		const resB = await pubB;
		expect(resB.status).toBe(200);
		expect(await catalogRevision(handler, "handover-id")).toBe(2);
		expect(await descriptorSha256(handler, "handover-id")).toBe(
			await sha256Hex(zipB),
		);
		expect(await servedAssetSha256(handler, "handover-id", 2)).toBe(
			await sha256Hex(zipB),
		);
	});

	it("reports a committed publish as incomplete, not 500, when the post-commit staging read fails", async () => {
		const bucket = createMemoryR2Bucket();
		const inner = createR2AssetStore(bucket);
		// Set once the publish commit lands; the post-commit staging read
		// is the only `get` that runs afterwards.
		const flag = { committed: false };
		const assets: CatalogAssetStore = {
			head: (key) => inner.head(key),
			get: (key) => {
				if (key.startsWith("staging/") && flag.committed) {
					return Promise.reject(new Error("injected staging get failure"));
				}
				return inner.get(key);
			},
			put: (key, body, meta) => inner.put(key, body, meta),
			delete: (key) => inner.delete(key),
		};
		const { handler, github } = makeEnv({
			assets,
			wrapSql: (executor) =>
				tapSql(executor, isPublishCommit, () => {
					flag.committed = true;
				}),
		});
		const cookie = await login(handler, github, 1208, "olivia");
		const { packageId, sha256: v1Sha } = await publishZipFlow(
			handler,
			cookie,
			"staging-read-fail",
			"1.0.0",
		);
		// Re-arm for the update publish: the first publish already proved
		// the post-commit read degrades to "incomplete".
		flag.committed = false;
		await stageZip(handler, cookie, packageId, "staging-read-fail", "1.1.0");

		const publish = await publishRequest(handler, cookie, packageId);
		// The publish DID commit: the response must say so honestly with
		// an incomplete cleanup instead of surfacing a 500.
		expect(publish.status).toBe(200);
		expect(
			((await publish.json()) as { archiveCleanup?: string }).archiveCleanup,
		).toBe("incomplete");
		expect(await catalogRevision(handler, "staging-read-fail")).toBe(2);
		expect(await descriptorSha256(handler, "staging-read-fail")).not.toBe(
			v1Sha,
		);
		// The staging object was kept (a possibly-newer candidate is never
		// deleted on a failed read); the superseded r1 object was
		// reclaimed. A later revoke retries the staging delete.
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(true);
		expect(bucket.objects.has(assetKeyFor("staging-read-fail", 1))).toBe(false);
		const revoke = await revokeRequest(handler, cookie, packageId);
		expect(revoke.status).toBe(200);
		expect(bucket.objects.has(stagingKeyFor(packageId))).toBe(false);
	});
});
