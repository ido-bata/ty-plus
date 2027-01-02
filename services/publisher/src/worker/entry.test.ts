import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createD1AuthStore } from "../auth/d1/store";
import { SESSION_COOKIE_NAME } from "../auth/handler";
import { sha256Hex } from "../auth/oauth/crypto";
import type { PublisherWorkerEnv } from "../index";
import { createSqliteD1Database } from "../testkit/d1-sqlite";
import { createMemoryR2Bucket } from "../testkit/r2-memory";
import workerEntry from "./entry";

/**
 * Worker-entry wiring test: the bundled entry shape (`fetch(request, env)`)
 * against real binding implementations — `node:sqlite` standing in for D1
 * with BOTH production migrations applied, and an in-memory R2 bucket.
 * Deep route behavior is covered by `handler.test.ts`; here we prove the
 * entry reaches the composed handler and fails closed without bindings.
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
	readFileSync(new URL(`../../migrations/${file}`, import.meta.url), "utf8"),
);

const OFFICIAL_ORIGIN = "https://official-catalog.test";

/**
 * Stub the global fetch for the official-catalog upstream: an empty
 * published set. Every other upstream path answers the contract 404.
 */
function stubOfficialCatalogFetch(): void {
	vi.stubGlobal("fetch", (async (input: RequestInfo | URL) => {
		const url =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url;
		const parsed = new URL(url);
		if (
			parsed.origin === OFFICIAL_ORIGIN &&
			parsed.pathname === "/catalog/v1/contents"
		) {
			return Response.json({
				items: [],
				total: 0,
				limit: 100,
				offset: 0,
			});
		}
		return new Response("not found", { status: 404 });
	}) as typeof fetch);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

async function makeEnv(
	overrides: Partial<PublisherWorkerEnv> = {},
): Promise<PublisherWorkerEnv> {
	const { database } = await createSqliteD1Database(MIGRATIONS);
	return {
		DB: database,
		ARCHIVES: createMemoryR2Bucket(),
		GITHUB_WEBHOOK_SECRET: "test-webhook-secret",
		...overrides,
	};
}

const fetch = (request: Request, env: PublisherWorkerEnv): Promise<Response> =>
	workerEntry.fetch(request, env);

describe("publisher worker entry", () => {
	it("serves /health through the composed handler", async () => {
		const response = await fetch(
			new Request("https://publisher.test/health"),
			await makeEnv(),
		);
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ ok: true });
	});

	it("serves the unified /catalog/v1 read face from D1 plus the official upstream", async () => {
		stubOfficialCatalogFetch();
		const response = await fetch(
			new Request("https://publisher.test/catalog/v1/contents"),
			await makeEnv({ OFFICIAL_CATALOG_ORIGIN: OFFICIAL_ORIGIN }),
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			items: unknown[];
			total: number;
		};
		expect(body.items).toEqual([]);
		expect(body.total).toBe(0);
	});

	it("fails closed with 503 on /catalog/v1 when no official origin is configured", async () => {
		const env = await makeEnv();
		const catalog = await fetch(
			new Request("https://publisher.test/catalog/v1/contents"),
			env,
		);
		expect(catalog.status).toBe(503);
		const body = (await catalog.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("service_unavailable");
		// Liveness is unaffected: /health does not depend on the catalog plane.
		const health = await fetch(
			new Request("https://publisher.test/health"),
			env,
		);
		expect(health.status).toBe(200);
	});

	it("answers /auth/v1/me with the contract 401 envelope without a session", async () => {
		const response = await fetch(
			new Request("https://publisher.test/auth/v1/me"),
			await makeEnv(),
		);
		expect(response.status).toBe(401);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("unauthenticated");
	});

	it("resolves a seeded D1 session to a principal on /auth/v1/me", async () => {
		const env = await makeEnv();
		const store = createD1AuthStore(env.DB);
		const nowIso = new Date().toISOString();
		await store.upsertCreator({
			creatorId: "cr-entry-test",
			provider: "github",
			subject: "4242",
			handle: "entry-test",
			role: "creator",
			nowIso,
		});
		const token = "entry-test-session-token";
		await store.createSession({
			tokenHash: await sha256Hex(token),
			creatorId: "cr-entry-test",
			expiresAt: new Date(Date.now() + 60_000).toISOString(),
			nowIso,
		});
		const response = await fetch(
			new Request("https://publisher.test/auth/v1/me", {
				headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
			}),
			env,
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			principal?: { creatorId?: string; handle?: string };
		};
		expect(body.principal?.creatorId).toBe("cr-entry-test");
		expect(body.principal?.handle).toBe("entry-test");
	});

	it("returns the contract 404 envelope for unknown routes", async () => {
		const response = await fetch(
			new Request("https://publisher.test/nope"),
			await makeEnv(),
		);
		expect(response.status).toBe(404);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("content_not_found");
	});

	it("fails closed with 503 when the D1/R2 bindings are absent", async () => {
		const env = await makeEnv();
		const response = await workerEntry.fetch(
			new Request("https://publisher.test/health"),
			{
				...env,
				DB: undefined,
				ARCHIVES: undefined,
			} as unknown as PublisherWorkerEnv,
		);
		expect(response.status).toBe(503);
		const body = (await response.json()) as { error?: { code?: string } };
		expect(body.error?.code).toBe("service_unavailable");
	});

	it("serves /health on the S3-compatible backend without an R2 binding", async () => {
		const env = await makeEnv();
		const response = await workerEntry.fetch(
			new Request("https://publisher.test/health"),
			{
				...env,
				ARCHIVES: undefined,
				ASSET_S3_ENDPOINT: "https://s3.invalid.example",
				ASSET_S3_REGION: "us-west-004",
				ASSET_S3_BUCKET: "test-archives",
				ASSET_S3_ACCESS_KEY_ID: "test-key",
				ASSET_S3_SECRET_ACCESS_KEY: "test-secret",
			},
		);
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ ok: true });
	});

	it("fails closed with 503 on a partial ASSET_S3_* configuration", async () => {
		const env = await makeEnv();
		const response = await workerEntry.fetch(
			new Request("https://publisher.test/health"),
			{
				...env,
				ARCHIVES: undefined,
				ASSET_S3_ENDPOINT: "https://s3.invalid.example",
				ASSET_S3_REGION: "us-west-004",
				ASSET_S3_BUCKET: "test-archives",
				ASSET_S3_ACCESS_KEY_ID: "test-key",
			} as unknown as PublisherWorkerEnv,
		);
		expect(response.status).toBe(503);
	});
});
