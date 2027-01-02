import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { CatalogEntry } from "@ty-plus/catalog";
import {
	createD1AuthStore,
	createPublisherHandlerFromEnv,
	sha256Hex,
} from "@ty-plus/publisher";
import { createSqliteD1Database } from "@ty-plus/publisher/testkit/d1-sqlite";
import { createMemoryR2Bucket } from "@ty-plus/publisher/testkit/r2-memory";
import { packageZip } from "@ty-plus/publisher/testkit/zip-builder";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE } from "../lib/site";
import { getCatalogDetail, searchCatalog } from "./catalog";
import { relayPublisher } from "./publisher";
import {
	type PublisherServiceBinding,
	publisherUpstreamFromEnv,
	relayPublisherRequest,
} from "./publisher-relay";

const worker = vi.hoisted(() => ({
	env: undefined as { PUBLISHER: PublisherServiceBinding } | undefined,
}));

vi.mock("cloudflare:workers", () => ({
	get env() {
		return worker.env;
	},
}));

/**
 * `createServerFn` normally compiles `.handler()` into a client RPC stub
 * plus a server-side handler (the Start vite plugin transform, absent
 * under vitest). Stub it so the exported server functions expose their
 * REAL handler bodies — the exact code `src/routes/catalog/*` loaders
 * invoke — while the RPC transport stays out of scope for this test.
 */
vi.mock("@tanstack/react-start", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@tanstack/react-start")>();
	type ServerFnHandler = (ctx: { data: unknown }) => Promise<unknown>;
	interface StubBuilder {
		validator(validate: unknown): StubBuilder;
		handler(
			fn: ServerFnHandler,
		): (opts?: { data?: unknown }) => Promise<unknown>;
	}
	const createStubBuilder = (): StubBuilder => {
		const builder: StubBuilder = {
			validator: () => builder,
			handler: (fn) => async (opts) => fn({ data: opts?.data }),
		};
		return builder;
	};
	return { ...actual, createServerFn: createStubBuilder };
});

/**
 * Local integration test for the same-origin publisher relay (Issue
 * #1013): the exact code path the `/auth/v1/$`, `/publisher/v1/$`,
 * `/catalog/v1/$` and `/assets/$` server routes take, with the REAL
 * publisher handler (`createPublisherHandlerFromEnv`) as the upstream —
 * `node:sqlite`/`bun:sqlite` standing in for D1 with both production
 * migrations applied, and an in-memory R2 bucket.
 *
 * Covers the Issue acceptance surface through the relay: `/auth/v1/me`,
 * `/publisher/v1/packages` (create + ZIP archive upload + GitHub release
 * sync + revoke), and `/catalog/v1/contents` (+ download descriptor and
 * `/assets/*` bytes), asserting Cookie/status/error-envelope/binary
 * transparency.
 */

const MIGRATIONS = [
	"0001_auth.sql",
	"0002_dynamic_catalog.sql",
	"0003_publish_concurrency.sql",
	"0004_provider_identities.sql",
	"0005_listings.sql",
	"0006_work_links.sql",
	"0007_consent_version_change.sql",
].map((file) =>
	readFileSync(
		new URL(`../../../services/publisher/migrations/${file}`, import.meta.url),
		"utf8",
	),
);

const WEB_ORIGIN = "https://web.test";
const SESSION_TOKEN = "relay-session-token";
const NOW_ISO = "2026-06-01T00:00:00.000Z";

interface FakeGitHub {
	releases: Map<string, Map<string, unknown>>;
	assets: Map<string, Uint8Array>;
}

/**
 * Fake official (Git-managed) catalog plane, served over HTTP exactly
 * like the deployed static catalog Worker (Issue #1023): the publisher's
 * unified read face merges it with the D1 community projection.
 */
const OFFICIAL_ORIGIN = "https://official-catalog.test";

/**
 * The contract 404 envelope the real catalog Worker returns for unknown
 * content. The publisher's official-plane adapter only treats THIS shape
 * as "absent" — a bare 404 would fail closed as an outage (Issue #1023
 * re-audit), so the fake must speak the real contract.
 */
const officialNotFound = (): Response =>
	Response.json(
		{
			error: {
				code: "content_not_found",
				message: "Requested content is not available.",
			},
		},
		{ status: 404 },
	);

interface FakeOfficialCatalog {
	entries: CatalogEntry[];
	assets: Map<string, Uint8Array>;
}

const sha256Bytes = (bytes: Uint8Array): string =>
	createHash("sha256").update(bytes).digest("hex");

function makeOfficialEntry(
	contentId: string,
	body: Uint8Array,
): { entry: CatalogEntry; assetKey: string } {
	const sha256 = sha256Bytes(body);
	const fileName = `${contentId}-official.zip`;
	return {
		entry: {
			contentId,
			revision: 1,
			type: "preset",
			title: `Official ${contentId}`,
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [{ name: fileName, size: body.byteLength, sha256 }],
			publishedAt: "2026-01-01T00:00:00.000Z",
		},
		assetKey: `assets/${contentId}/r1/${fileName}`,
	};
}

function makeUpstreamFetch(
	github: FakeGitHub,
	official: FakeOfficialCatalog,
): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url;
		const parsed = new URL(url);

		if (parsed.href === "https://github.com/login/oauth/access_token") {
			return Response.json({ access_token: "relay-oauth-token" });
		}
		if (parsed.href === "https://api.github.com/user") {
			return Response.json({ id: 777, login: "relaytest" });
		}

		// Official catalog plane: /catalog/v1 read contract + /assets/*.
		if (parsed.origin === OFFICIAL_ORIGIN) {
			if (parsed.pathname === "/catalog/v1/contents") {
				const limit = Number(parsed.searchParams.get("limit") ?? "50");
				const offset = Number(parsed.searchParams.get("offset") ?? "0");
				return Response.json({
					items: official.entries.slice(offset, offset + limit),
					total: official.entries.length,
					limit,
					offset,
				});
			}
			const detailMatch = /^\/catalog\/v1\/contents\/([^/]+)$/.exec(
				parsed.pathname,
			);
			if (detailMatch) {
				const entry = official.entries.find(
					(candidate) =>
						candidate.contentId === decodeURIComponent(detailMatch[1] ?? ""),
				);
				if (!entry) return officialNotFound();
				return Response.json(entry);
			}
			const asset = official.assets.get(parsed.pathname.slice(1));
			if (asset && (init?.method ?? "GET") === "GET") {
				return new Response(
					asset.buffer.slice(
						asset.byteOffset,
						asset.byteOffset + asset.byteLength,
					) as ArrayBuffer,
					{ status: 200 },
				);
			}
			return officialNotFound();
		}

		const tagMatch = /^\/repos\/([^/]+\/[^/]+)\/releases\/tags\/([^/]+)$/.exec(
			parsed.pathname,
		);
		if (parsed.origin === "https://api.github.com" && tagMatch) {
			const release = github.releases
				.get(tagMatch[1] ?? "")
				?.get(decodeURIComponent(tagMatch[2] ?? ""));
			if (!release) return new Response("not found", { status: 404 });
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

async function makePublisherUpstream() {
	const { database } = await createSqliteD1Database(MIGRATIONS);
	const archives = createMemoryR2Bucket();
	const authStore = createD1AuthStore(database);
	const github: FakeGitHub = { releases: new Map(), assets: new Map() };
	// One published official entry proves the unified read face merges
	// both planes (Issue #1023 acceptance).
	const officialBytes = new TextEncoder().encode("official-relay-payload");
	const { entry: officialEntry, assetKey } = makeOfficialEntry(
		"official-pack",
		officialBytes,
	);
	const official: FakeOfficialCatalog = {
		entries: [officialEntry],
		assets: new Map([[assetKey, officialBytes]]),
	};
	const fetchImpl = makeUpstreamFetch(github, official);
	const now = () => new Date(NOW_ISO);

	await authStore.upsertCreator({
		creatorId: "cr-relay",
		provider: "github",
		subject: "777",
		handle: "relaytest",
		role: "creator",
		nowIso: NOW_ISO,
	});
	await authStore.createSession({
		tokenHash: await sha256Hex(SESSION_TOKEN),
		creatorId: "cr-relay",
		expiresAt: "2027-01-01T00:00:00.000Z",
		nowIso: NOW_ISO,
	});

	const handler = createPublisherHandlerFromEnv(
		{
			DB: database,
			ARCHIVES: archives,
			OFFICIAL_CATALOG_ORIGIN: OFFICIAL_ORIGIN,
			GITHUB_WEBHOOK_SECRET: "relay-webhook-secret",
			GITHUB_OAUTH_CLIENT_ID: "cid",
			GITHUB_OAUTH_CLIENT_SECRET: "csec",
			GITHUB_OAUTH_REDIRECT_URI: `${WEB_ORIGIN}/auth/v1/github/callback`,
		},
		{ auth: { store: authStore }, fetchImpl, now },
	);

	// The service-binding shape: `Fetcher.fetch` receiving the inbound
	// Request unchanged.
	const binding: PublisherServiceBinding = {
		fetch: (input, init) => handler(new Request(input, init)),
	};
	return { binding, github, archives, official };
}

function webRequest(
	path: string,
	init: {
		method?: string;
		cookie?: boolean;
		body?: BodyInit;
		headers?: Record<string, string>;
	} = {},
): Request {
	const headers = new Headers(init.headers);
	if (init.cookie) headers.set("cookie", `ty_plus_session=${SESSION_TOKEN}`);
	return new Request(`${WEB_ORIGIN}${path}`, {
		method: init.method ?? "GET",
		headers,
		body: init.body,
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("publisherUpstreamFromEnv", () => {
	it("prefers the PUBLISHER service binding", () => {
		const binding = { fetch: async () => new Response("ok") };
		expect(
			publisherUpstreamFromEnv({
				PUBLISHER: binding,
				TY_PLUS_PUBLISHER_ORIGIN: "https://example.test",
			}),
		).toBe(binding);
	});

	it("falls back to TY_PLUS_PUBLISHER_ORIGIN", () => {
		expect(
			publisherUpstreamFromEnv({
				TY_PLUS_PUBLISHER_ORIGIN: "https://publisher.example.test/",
			}),
		).toBe("https://publisher.example.test");
	});

	it("returns null when nothing is configured", () => {
		expect(publisherUpstreamFromEnv({})).toBeNull();
		expect(publisherUpstreamFromEnv(undefined)).toBeNull();
	});
});

describe("relayPublisherRequest", () => {
	it("passes the request through a service binding untouched", async () => {
		let seen: Request | undefined;
		const binding: PublisherServiceBinding = {
			fetch: async (input) => {
				seen = input as Request;
				return new Response("upstream", {
					status: 418,
					headers: { "set-cookie": "ty_plus_session=abc; HttpOnly" },
				});
			},
		};
		const request = webRequest("/auth/v1/me", {
			cookie: true,
			headers: { "x-custom": "yes" },
		});
		const response = await relayPublisherRequest(request, binding);
		expect(response.status).toBe(418);
		expect(response.headers.get("set-cookie")).toContain("ty_plus_session=abc");
		// The binding receives the original Request — same URL (web origin),
		// same headers including Cookie.
		expect(seen?.url).toBe(`${WEB_ORIGIN}/auth/v1/me`);
		expect(seen?.headers.get("cookie")).toBe(
			`ty_plus_session=${SESSION_TOKEN}`,
		);
		expect(seen?.headers.get("x-custom")).toBe("yes");
	});

	it("rewrites the URL for an https origin upstream and keeps redirect: manual", async () => {
		const calls: { url: string; init?: RequestInit }[] = [];
		vi.stubGlobal("fetch", (async (
			input: RequestInfo | URL,
			init?: RequestInit,
		) => {
			calls.push({
				url:
					typeof input === "string"
						? input
						: input instanceof URL
							? input.href
							: input.url,
				init,
			});
			return new Response("origin-response", { status: 302 });
		}) as typeof fetch);
		const response = await relayPublisherRequest(
			webRequest("/auth/v1/github/start?returnTo=%2Fdashboard", {
				cookie: true,
			}),
			"https://publisher.example.test",
		);
		expect(response.status).toBe(302);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe(
			"https://publisher.example.test/auth/v1/github/start?returnTo=%2Fdashboard",
		);
		expect(calls[0]?.init?.redirect).toBe("manual");
		const headers = calls[0]?.init?.headers as Headers | undefined;
		expect(headers?.get("cookie")).toBe(`ty_plus_session=${SESSION_TOKEN}`);
	});

	it("relays OAuth binding, cleanup, and session cookies through the HTTPS publisher origin", async () => {
		const upstream = "https://publisher.example.test";
		const { binding } = await makePublisherUpstream();
		vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
			expect(new URL(String(input)).origin).toBe(upstream);
			expect(init?.redirect).toBe("manual");
			return binding.fetch(input, init);
		});
		const start = await relayPublisherRequest(
			webRequest("/auth/v1/github/start?returnTo=%2Fdashboard"),
			upstream,
		);
		expect(start.status).toBe(302);
		const authorize = new URL(start.headers.get("location")!);
		expect(authorize.searchParams.get("redirect_uri")).toBe(
			`${WEB_ORIGIN}/auth/v1/github/callback`,
		);
		const [bindingCookie] = start.headers.getSetCookie();
		expect(bindingCookie).toMatch(
			/^__Host-ty_plus_oauth_github=[A-Za-z0-9_-]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/,
		);

		const callback = await relayPublisherRequest(
			webRequest(
				`/auth/v1/github/callback?code=relay&state=${authorize.searchParams.get("state")}`,
				{
					headers: { cookie: bindingCookie!.split(";")[0]! },
				},
			),
			upstream,
		);
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe("/dashboard");
		const cookies = callback.headers.getSetCookie();
		expect(cookies).toEqual([
			expect.stringMatching(/^ty_plus_session=[A-Za-z0-9_-]+;/),
			"__Host-ty_plus_oauth_github=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
		]);

		const session = await relayPublisherRequest(
			webRequest("/auth/v1/session", {
				headers: { cookie: cookies[0]!.split(";")[0]! },
			}),
			upstream,
		);
		expect(session.status).toBe(200);
		expect(await session.json()).toMatchObject({
			principal: { creatorId: "cr-relay", provider: "github", subject: "777" },
		});
	});

	it("returns a contract 503 envelope when no upstream is configured", async () => {
		const response = await relayPublisher(
			webRequest("/auth/v1/me", { cookie: true }),
		);
		expect(response.status).toBe(503);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("service_unavailable");
	});
});

describe("publisher relay integration (real publisher handler upstream)", () => {
	it("serves /auth/v1/me through the relay with the session cookie", async () => {
		const { binding } = await makePublisherUpstream();
		const response = await relayPublisherRequest(
			webRequest("/auth/v1/me", { cookie: true }),
			binding,
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			principal?: { creatorId?: string; handle?: string };
		};
		expect(body.principal?.creatorId).toBe("cr-relay");
		expect(body.principal?.handle).toBe("relaytest");
	});

	it("answers /auth/v1/me with 401 unauthenticated without a cookie", async () => {
		const { binding } = await makePublisherUpstream();
		const response = await relayPublisherRequest(
			webRequest("/auth/v1/me"),
			binding,
		);
		expect(response.status).toBe(401);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("unauthenticated");
	});

	it("runs the full package lifecycle: create, ZIP upload, GitHub sync, catalog read, revoke", async () => {
		const { binding, github } = await makePublisherUpstream();
		const relay = (request: Request) => relayPublisherRequest(request, binding);

		// 1. Create a draft package.
		const create = await relay(
			webRequest("/publisher/v1/packages", {
				method: "POST",
				cookie: true,
				body: JSON.stringify({
					contentId: "relay-pack",
					version: "1.0.0",
					type: "plugin",
					title: "Relay pack",
					description: "Relay integration package.",
					platforms: ["after-effects"],
					license: { id: "MIT" },
				}),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(create.status).toBe(201);
		const created = (await create.json()) as { packageId?: string };
		const packageId = created.packageId ?? "";
		expect(packageId).not.toBe("");

		// 2. ZIP archive upload (binary passthrough).
		const zip = await packageZip("relay-pack", "1.0.0");
		const zipBody = zip.buffer.slice(
			zip.byteOffset,
			zip.byteOffset + zip.byteLength,
		) as ArrayBuffer;
		const upload = await relay(
			webRequest(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie: true,
				body: zipBody,
				headers: { "content-type": "application/zip" },
			}),
		);
		expect(upload.status).toBe(200);

		// 3. GitHub release sync (source registration -> ingest -> publish).
		const repo = "relay/pkg";
		const assetUrl = `https://github.com/${repo}/releases/download/v1.0.0/pkg.zip`;
		github.assets.set(assetUrl, zip);
		let tags = github.releases.get(repo);
		if (!tags) {
			tags = new Map();
			github.releases.set(repo, tags);
		}
		tags.set("v1.0.0", {
			tag_name: "v1.0.0",
			assets: [
				{
					name: "pkg.zip",
					size: zip.byteLength,
					browser_download_url: assetUrl,
				},
			],
		});
		const sync = await relay(
			webRequest(`/publisher/v1/packages/${packageId}/source/github`, {
				method: "POST",
				cookie: true,
				body: JSON.stringify({ repo, tag: "v1.0.0" }),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(sync.status).toBe(200);

		// 4. Unified catalog projection serves official + community entries.
		const contents = await relay(webRequest("/catalog/v1/contents"));
		expect(contents.status).toBe(200);
		const listing = (await contents.json()) as {
			items: { contentId?: string }[];
			total: number;
		};
		expect(listing.total).toBe(2);
		expect(listing.items.map((item) => item.contentId).sort()).toEqual([
			"official-pack",
			"relay-pack",
		]);

		// The official entry resolves detail, descriptor, and bytes through
		// the same web-origin relay — bytes proxied from the official plane.
		const officialDetail = await relay(
			webRequest("/catalog/v1/contents/official-pack"),
		);
		expect(officialDetail.status).toBe(200);
		const officialDownload = await relay(
			webRequest("/catalog/v1/contents/official-pack/download"),
		);
		expect(officialDownload.status).toBe(200);
		const officialDescriptor = (await officialDownload.json()) as {
			url?: string;
		};
		expect(officialDescriptor.url?.startsWith(`${WEB_ORIGIN}/assets/`)).toBe(
			true,
		);
		const officialAsset = await relay(
			webRequest(new URL(officialDescriptor.url ?? "").pathname),
		);
		expect(officialAsset.status).toBe(200);
		expect(sha256Bytes(new Uint8Array(await officialAsset.arrayBuffer()))).toBe(
			sha256Bytes(new TextEncoder().encode("official-relay-payload")),
		);

		const download = await relay(
			webRequest("/catalog/v1/contents/relay-pack/download"),
		);
		expect(download.status).toBe(200);
		const descriptor = (await download.json()) as { url?: string };
		// The descriptor URL is built from the request origin — the web
		// origin — proving same-origin asset addressing survives the relay.
		expect(descriptor.url?.startsWith(`${WEB_ORIGIN}/assets/`)).toBe(true);

		const assetPath = new URL(descriptor.url ?? "").pathname;
		const asset = await relay(webRequest(assetPath));
		expect(asset.status).toBe(200);
		const assetBytes = new Uint8Array(await asset.arrayBuffer());
		expect(assetBytes.byteLength).toBe(zip.byteLength);

		// 5. Revoke removes the package from the catalog projection.
		const revoke = await relay(
			webRequest(`/publisher/v1/packages/${packageId}/revoke`, {
				method: "POST",
				cookie: true,
			}),
		);
		expect(revoke.status).toBe(200);

		const after = await relay(webRequest("/catalog/v1/contents"));
		const afterBody = (await after.json()) as { total: number };
		// Revoking the community package leaves the official entry.
		expect(afterBody.total).toBe(1);
		const detail = await relay(webRequest("/catalog/v1/contents/relay-pack"));
		expect(detail.status).toBe(404);
	});
});

describe("catalog loader server functions (the /catalog page path)", () => {
	it("does not fetch a download descriptor for an external listing", async () => {
		const external: CatalogEntry = {
			contentId: "sample-plugin",
			revision: 1,
			type: "plugin",
			title: "Sample plugin",
			platforms: ["after-effects"],
			author: { name: "Example author" },
			license: { id: "MIT" },
			files: [],
			publishedAt: "2026-01-01T00:00:00.000Z",
			listing: {
				canonicalUrl: "https://example.org/releases",
				relation: "third-party",
				targets: [{ url: "https://example.org/releases" }],
			},
		};
		const fetch = vi.fn(async (_request: Request) => Response.json(external));
		worker.env = { PUBLISHER: { fetch } };
		try {
			const detail = await getCatalogDetail({
				data: { contentId: external.contentId },
			});
			expect(detail).toMatchObject({
				status: "ok",
				download: null,
				downloadError: false,
				entry: { listing: external.listing },
			});
			expect(fetch).toHaveBeenCalledTimes(1);
			expect(new URL(fetch.mock.calls[0][0].url).pathname).toBe(
				"/catalog/v1/contents/sample-plugin",
			);
		} finally {
			worker.env = undefined;
		}
	});

	it("uses the service binding for search and detail when public fetch is unavailable", async () => {
		const { binding } = await makePublisherUpstream();
		const publicFetch = vi
			.fn()
			.mockRejectedValue(new Error("public fetch unavailable"));
		vi.stubGlobal("fetch", publicFetch);
		worker.env = { PUBLISHER: binding };

		try {
			const search = await searchCatalog({ data: { page: 1 } });
			expect(search).toMatchObject({
				status: "ok",
				data: { items: [{ contentId: "official-pack" }] },
			});
			const detail = await getCatalogDetail({
				data: { contentId: "official-pack" },
			});
			expect(detail).toMatchObject({
				status: "ok",
				entry: { contentId: "official-pack" },
				download: { url: expect.stringContaining(`${SITE.url}/assets/`) },
			});
			expect(publicFetch).not.toHaveBeenCalled();
		} finally {
			worker.env = undefined;
		}
	});

	/**
	 * Issue #1023 re-audit: the relay tests above prove
	 * `/catalog/v1/*` → publisher handler, but the `/catalog` pages read
	 * through `searchCatalog` / `getCatalogDetail` in `server/catalog.ts`
	 * — a DIFFERENT path (catalog origin + `lib/catalog/client.ts`, the
	 * same contract CEP product builds use). This block runs BOTH paths
	 * against the same real publisher handler and asserts they return
	 * the same published set, filter results, and detail/descriptor.
	 */
	it("serves the same unified set, filters, and detail as the relay", async () => {
		const { binding } = await makePublisherUpstream();
		const relay = (request: Request) => relayPublisherRequest(request, binding);

		// Publish one community package so the unified set has both planes.
		const create = await relay(
			webRequest("/publisher/v1/packages", {
				method: "POST",
				cookie: true,
				body: JSON.stringify({
					contentId: "loader-pack",
					version: "1.0.0",
					type: "plugin",
					title: "Loader pack",
					description: "Loader path package.",
					platforms: ["after-effects"],
					license: { id: "MIT" },
				}),
				headers: { "content-type": "application/json" },
			}),
		);
		expect(create.status).toBe(201);
		const { packageId } = (await create.json()) as { packageId: string };
		const zip = await packageZip("loader-pack", "1.0.0");
		const upload = await relay(
			webRequest(`/publisher/v1/packages/${packageId}/archive`, {
				method: "PUT",
				cookie: true,
				body: zip.buffer.slice(
					zip.byteOffset,
					zip.byteOffset + zip.byteLength,
				) as ArrayBuffer,
			}),
		);
		expect(upload.status).toBe(200);
		const publish = await relay(
			webRequest(`/publisher/v1/packages/${packageId}/publish`, {
				method: "POST",
				cookie: true,
			}),
		);
		expect(publish.status).toBe(200);

		// The server functions fetch `${catalogOrigin()}/catalog/v1/*`
		// with the global fetch — route those calls into the same real
		// publisher handler the relay binding uses.
		const catalogCalls: string[] = [];
		vi.stubGlobal("fetch", (async (
			input: RequestInfo | URL,
			init?: RequestInit,
		) => {
			const url =
				typeof input === "string"
					? input
					: input instanceof URL
						? input.href
						: input.url;
			const parsed = new URL(url);
			catalogCalls.push(url);
			if (
				parsed.pathname.startsWith("/catalog/v1") ||
				parsed.pathname.startsWith("/assets/")
			) {
				return binding.fetch(new Request(url, init));
			}
			return new Response(`unmocked fetch: ${url}`, { status: 500 });
		}) as typeof fetch);

		// --- published set: server fn vs relay -------------------------
		const fnSearch = await searchCatalog({ data: { page: 1 } });
		expect(fnSearch.status).toBe("ok");
		const relaySearch = await relay(webRequest("/catalog/v1/contents"));
		expect(relaySearch.status).toBe(200);
		const relayBody = (await relaySearch.json()) as {
			items: { contentId: string }[];
			total: number;
		};
		expect(fnSearch.status === "ok" && fnSearch.data.total).toBe(
			relayBody.total,
		);
		const fnIds =
			fnSearch.status === "ok"
				? fnSearch.data.items.map((item) => item.contentId).sort()
				: [];
		expect(fnIds).toEqual(relayBody.items.map((item) => item.contentId).sort());
		expect(fnIds).toEqual(["loader-pack", "official-pack"]);
		// Origin resolution went through the real config path.
		expect(
			catalogCalls.every((call) =>
				call.startsWith(
					"https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev/catalog/v1",
				),
			),
		).toBe(true);

		// --- filter: same query, same result ---------------------------
		const fnFiltered = await searchCatalog({
			data: { q: "official", page: 1 },
		});
		const relayFiltered = await relay(
			webRequest("/catalog/v1/contents?q=official"),
		);
		const relayFilteredBody = (await relayFiltered.json()) as {
			total: number;
			items: { contentId: string }[];
		};
		expect(fnFiltered.status).toBe("ok");
		expect(fnFiltered.status === "ok" ? fnFiltered.data.total : -1).toBe(
			relayFilteredBody.total,
		);
		expect(relayFilteredBody.total).toBe(1);
		expect(relayFilteredBody.items[0]?.contentId).toBe("official-pack");

		// --- detail + download descriptor ------------------------------
		const fnDetail = await getCatalogDetail({
			data: { contentId: "official-pack" },
		});
		const relayDetail = await relay(
			webRequest("/catalog/v1/contents/official-pack"),
		);
		expect(relayDetail.status).toBe(200);
		const relayEntry = (await relayDetail.json()) as {
			contentId: string;
			revision: number;
			files: { name: string; sha256: string; size: number }[];
		};
		expect(fnDetail.status).toBe("ok");
		if (fnDetail.status === "ok") {
			expect(fnDetail.entry.contentId).toBe(relayEntry.contentId);
			expect(fnDetail.entry.revision).toBe(relayEntry.revision);
			expect(fnDetail.entry.files).toEqual(relayEntry.files);
			// The descriptor resolves the same revision-scoped asset path
			// (only the origin differs: web origin via relay vs catalog
			// origin via the server function).
			expect(fnDetail.download).not.toBeNull();
			const fnAssetPath = new URL(fnDetail.download?.url ?? "").pathname;
			const relayDesc = await relay(
				webRequest("/catalog/v1/contents/official-pack/download"),
			);
			const relayDescriptor = (await relayDesc.json()) as {
				url: string;
				sha256: string;
				fileName: string;
			};
			expect(new URL(relayDescriptor.url).pathname).toBe(fnAssetPath);
			expect(fnDetail.download?.sha256).toBe(relayDescriptor.sha256);
			expect(fnDetail.download?.fileName).toBe(relayDescriptor.fileName);
		}

		// --- not-found collapses identically ---------------------------
		const fnMissing = await getCatalogDetail({
			data: { contentId: "missing-pack" },
		});
		expect(fnMissing.status).toBe("not_found");
		const relayMissing = await relay(
			webRequest("/catalog/v1/contents/missing-pack"),
		);
		expect(relayMissing.status).toBe(404);
	});
});
