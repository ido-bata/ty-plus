import { readFileSync } from "node:fs";
import type { CatalogEntry } from "@ty-plus/catalog";
import { createMemoryAssetStore } from "@ty-plus/catalog/adapters/asset-store";
import { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import { SqlPackageRepo } from "@ty-plus/catalog/adapters/package-repo";
import { createInMemoryCatalogDb } from "@ty-plus/catalog/adapters/sqlite";
import { describe, expect, it } from "vitest";
import { createAuthHandler } from "./auth/handler";
import { createMemoryAuthStore } from "./auth/oauth/memory-store";
import { sha256Hex } from "./crypto";
import {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";
import { createMemoryOfficialCatalog } from "./testkit/official-catalog";
import { packageZip } from "./testkit/zip-builder";

/**
 * Integration tests for author work links (Issue #1190): the
 * `/publisher/v1` package/contents `links` write/read plane, the allowlist +
 * author-consistency validation, public projection rules (version
 * gating, third-party suppression) and the official-works overlay.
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
	return (async (input: RequestInfo | URL) => {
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
			return Response.json({ access_token: "tok-x" });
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
		config,
		fetchImpl,
		now,
	};
	return {
		handler: createPublisherHandler(deps),
		github,
		packages,
		catalog,
		officialCatalog,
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
	const state =
		new URL(start.headers.get("location") ?? "").searchParams.get("state") ??
		"";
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
	} = {},
): Request {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (init.cookie) {
		headers.cookie = init.cookie;
	}
	return new Request(`${ORIGIN}${path}`, {
		method: init.method ?? "GET",
		headers,
		body:
			init.body === undefined
				? undefined
				: init.body instanceof Uint8Array
					? (init.body.buffer.slice(
							init.body.byteOffset,
							init.body.byteOffset + init.body.byteLength,
						) as ArrayBuffer)
					: JSON.stringify(init.body),
	});
}

const PROFILE_LINK = {
	kind: "author-profile",
	provider: "x",
	url: "https://x.com/author_handle",
};

const LINKS_BODY = {
	links: [
		PROFILE_LINK,
		{
			kind: "announcement",
			provider: "x",
			url: "https://x.com/author_handle/status/1234567890",
			version: "1.0.0",
		},
		{
			kind: "announcement",
			provider: "x",
			url: "https://x.com/author_handle/status/9876543210",
		},
	],
};

async function publishZipPackage(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	contentId: string,
	version = "1.0.0",
): Promise<string> {
	const created = await handler(
		req("/publisher/v1/packages", {
			method: "POST",
			cookie,
			body: {
				contentId,
				version,
				type: "plugin",
				title: `Pkg ${contentId}`,
				description: "desc",
				platforms: ["after-effects"],
				license: { id: "MIT" },
			},
		}),
	);
	expect(created.status).toBe(201);
	const { packageId } = (await created.json()) as { packageId: string };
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
	return packageId;
}

async function createListing(
	handler: (r: Request) => Promise<Response>,
	cookie: string,
	contentId: string,
	relation: "author" | "third-party",
): Promise<string> {
	const created = await handler(
		req("/publisher/v1/listings", {
			method: "POST",
			cookie,
			body: {
				contentId,
				version: "1.0.0",
				type: "plugin",
				title: `Listing ${contentId}`,
				description: "An external canonical listing.",
				platforms: ["after-effects"],
				listing: {
					canonicalUrl: `https://example.com/works/${contentId}/`,
					relation,
					presenterName: "Presenter",
					originalAuthor: "Original Author",
					purpose: "Extends After Effects.",
					targets: [
						{
							label: "Windows",
							url: `https://example.com/works/${contentId}/download/win`,
						},
					],
					license: { id: "MIT", appliesToBinary: true },
				},
			},
		}),
	);
	expect(created.status).toBe(201);
	const { packageId } = (await created.json()) as { packageId: string };
	const publish = await handler(
		req(`/publisher/v1/packages/${packageId}/publish`, {
			method: "POST",
			cookie,
		}),
	);
	expect(publish.status).toBe(200);
	return packageId;
}

describe("work links (#1190)", () => {
	it("stores, validates and projects author links on a published package", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 111, "carol");
		const packageId = await publishZipPackage(
			env.handler,
			cookie,
			"linked-pack",
		);

		// Unauthenticated and foreign-owner writes are rejected.
		const anon = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				body: LINKS_BODY,
			}),
		);
		expect(anon.status).toBe(401);
		const other = await login(env.handler, env.github, 222, "dave");
		const foreign = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie: other,
				body: LINKS_BODY,
			}),
		);
		expect(foreign.status).toBe(403);

		// Allowlist + consistency validation.
		const bad = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie,
				body: {
					links: [
						{
							kind: "announcement",
							url: "https://evil.example.com/x",
						},
					],
				},
			}),
		);
		expect(bad.status).toBe(400);
		const mismatch = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie,
				body: {
					links: [
						{ kind: "author-profile", url: "https://x.com/author_handle" },
						{
							kind: "announcement",
							url: "https://x.com/impostor/status/1",
						},
					],
				},
			}),
		);
		expect(mismatch.status).toBe(400);

		const put = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie,
				body: LINKS_BODY,
			}),
		);
		expect(put.status).toBe(200);
		const stored = (await put.json()) as {
			items: { kind: string; account: string; url: string }[];
		};
		expect(stored.items).toHaveLength(3);
		expect(stored.items[0]?.account).toBe("author_handle");

		// Public projection: profile + both announcements (one version-
		// matched to 1.0.0, one unversioned).
		const detail = await env.handler(req("/catalog/v1/contents/linked-pack"));
		expect(detail.status).toBe(200);
		const entry = (await detail.json()) as CatalogEntry;
		expect(entry.authorProfile).toEqual({
			provider: "x",
			url: "https://x.com/author_handle",
		});
		expect(entry.announcements).toHaveLength(2);
		expect(entry.announcements?.map((link) => link.url)).toContain(
			"https://x.com/author_handle/status/1234567890",
		);

		// Removal path: PUT with an empty set clears the projection.
		const clear = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie,
				body: { links: [] },
			}),
		);
		expect(clear.status).toBe(200);
		const cleared = await env.handler(req("/catalog/v1/contents/linked-pack"));
		const clearedEntry = (await cleared.json()) as CatalogEntry;
		expect(clearedEntry.authorProfile).toBeUndefined();
		expect(clearedEntry.announcements).toBeUndefined();
	});

	it("gates version-tagged announcements on the published version", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, 111, "carol");
		const packageId = await publishZipPackage(
			env.handler,
			cookie,
			"versioned-pack",
			"2.0.0",
		);
		const put = await env.handler(
			req(`/publisher/v1/packages/${packageId}/links`, {
				method: "PUT",
				cookie,
				body: {
					links: [
						{ kind: "author-profile", url: "https://x.com/author_handle" },
						{
							kind: "announcement",
							url: "https://x.com/author_handle/status/1",
							version: "1.0.0",
						},
						{
							kind: "announcement",
							url: "https://x.com/author_handle/status/2",
							version: "2.0.0",
						},
					],
				},
			}),
		);
		expect(put.status).toBe(200);
		const detail = await env.handler(
			req("/catalog/v1/contents/versioned-pack"),
		);
		const entry = (await detail.json()) as CatalogEntry;
		expect(entry.announcements).toEqual([
			{ provider: "x", url: "https://x.com/author_handle/status/2" },
		]);
	});

	it("rejects author links on third-party listings but allows author listings", async () => {
		const env = makeEnv();
		const cookie = await login(env.handler, env.github, ADMIN_ID, "root");

		const thirdParty = await createListing(
			env.handler,
			cookie,
			"third-party-tool",
			"third-party",
		);
		const denied = await env.handler(
			req(`/publisher/v1/packages/${thirdParty}/links`, {
				method: "PUT",
				cookie,
				body: LINKS_BODY,
			}),
		);
		expect(denied.status).toBe(409);

		const authorListing = await createListing(
			env.handler,
			cookie,
			"author-tool",
			"author",
		);
		const allowed = await env.handler(
			req(`/publisher/v1/packages/${authorListing}/links`, {
				method: "PUT",
				cookie,
				body: LINKS_BODY,
			}),
		);
		expect(allowed.status).toBe(200);
		const detail = await env.handler(
			req("/catalog/v1/contents/author-tool?include=external-listings"),
		);
		const entry = (await detail.json()) as CatalogEntry;
		expect(entry.authorProfile?.provider).toBe("x");
		expect(entry.announcements?.length).toBeGreaterThan(0);
	});

	it("manages official-work links through the admin contents endpoint", async () => {
		const env = makeEnv();
		const admin = await login(env.handler, env.github, ADMIN_ID, "root");
		const creator = await login(env.handler, env.github, 111, "carol");

		const officialBytes = new TextEncoder().encode("official-bytes");
		const officialSha = await sha256Hex(officialBytes);
		const officialEntry: CatalogEntry = {
			contentId: "official-tool",
			revision: 1,
			type: "preset",
			title: "Official tool",
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [
				{
					name: "official-tool-r1.zip",
					size: officialBytes.byteLength,
					sha256: officialSha,
				},
			],
			publishedAt: "2026-01-01T00:00:00.000Z",
		};
		env.officialCatalog.setEntries([officialEntry]);
		env.officialCatalog.putAsset(
			"assets/official-tool/r1/official-tool-r1.zip",
			officialBytes,
			{ sha256: officialSha },
		);

		// Non-admin and unknown content are rejected.
		const forbidden = await env.handler(
			req("/publisher/v1/contents/official-tool/links", {
				method: "PUT",
				cookie: creator,
				body: LINKS_BODY,
			}),
		);
		expect(forbidden.status).toBe(403);
		const missing = await env.handler(
			req("/publisher/v1/contents/no-such/links", {
				method: "PUT",
				cookie: admin,
				body: LINKS_BODY,
			}),
		);
		expect(missing.status).toBe(404);

		const put = await env.handler(
			req("/publisher/v1/contents/official-tool/links", {
				method: "PUT",
				cookie: admin,
				body: {
					links: [
						{ kind: "author-profile", url: "https://github.com/ty-plus" },
						{
							kind: "announcement",
							url: "https://bsky.app/profile/ty-plus.dev/post/abc123",
						},
					],
				},
			}),
		);
		expect(put.status).toBe(200);
		const stored = (await put.json()) as { items: { packageId?: string }[] };
		expect(stored.items[0]?.packageId).toBeUndefined();

		const detail = await env.handler(req("/catalog/v1/contents/official-tool"));
		const entry = (await detail.json()) as CatalogEntry;
		expect(entry.authorProfile).toEqual({
			provider: "github",
			url: "https://github.com/ty-plus",
		});
		// Official works have no SemVer: the unversioned Bluesky
		// announcement still projects.
		expect(entry.announcements).toEqual([
			{
				provider: "bluesky",
				url: "https://bsky.app/profile/ty-plus.dev/post/abc123",
			},
		]);

		const get = await env.handler(
			req("/publisher/v1/contents/official-tool/links", {
				cookie: admin,
			}),
		);
		expect(get.status).toBe(200);
		expect(((await get.json()) as { items: unknown[] }).items).toHaveLength(2);
	});
});
