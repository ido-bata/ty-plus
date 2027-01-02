#!/usr/bin/env bun
/**
 * Local smoke of the bundled publisher Worker (no network, no deploy).
 *
 * Usage:
 *
 *   bun run services/publisher/scripts/build-worker.ts
 *   bun run services/publisher/scripts/smoke-worker.ts
 *
 * Imports `dist/worker.js`, installs stub bindings — a `node:sqlite`
 * database shaped like the D1 binding with BOTH production migrations
 * applied, an in-memory R2 bucket, and a webhook secret — and exercises
 * the entry wiring end to end (health / dynamic catalog read / auth 401 /
 * publisher 401 / unknown route / missing binding). A second pass swaps
 * the R2 binding for a complete `ASSET_S3_*` set (#1019) to prove the
 * S3-compatible fallback selects correctly; the SigV4 wire itself is
 * covered by `services/catalog/src/adapters/s3.test.ts`.
 *
 * Deep behavior (ZIP ingest, GitHub release sync, publish/revoke, session
 * auth) is covered by `src/handler.test.ts` and the web relay
 * integration test; this smoke proves only that the bundled entry reaches
 * the composed handler with real binding shapes. Exits non-zero on the
 * first mismatch.
 */
import { readFileSync } from "node:fs";
import { createSqliteD1Database } from "../src/testkit/d1-sqlite";
import { createMemoryR2Bucket } from "../src/testkit/r2-memory";

const bundleUrl = new URL("../dist/worker.js", import.meta.url);
const worker = (await import(bundleUrl.href)).default as {
	fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response>;
};
const handleFetch = worker.fetch;

const migrationsDir = new URL("../migrations/", import.meta.url);
const migrationSql = [
	"0001_auth.sql",
	"0002_dynamic_catalog.sql",
	"0003_publish_concurrency.sql",
	"0004_provider_identities.sql",
	"0005_listings.sql",
	"0006_work_links.sql",
	"0007_consent_version_change.sql",
].map((file) => readFileSync(new URL(file, migrationsDir), "utf8"));
const { database } = await createSqliteD1Database(migrationSql);

const OFFICIAL_ORIGIN = "https://official-catalog.invalid";

// The unified catalog face reads the official plane over HTTP
// (Issue #1023). Keep the smoke offline: stub the global fetch so the
// official upstream answers an empty published set and 404 elsewhere.
// The worker resolves `fetch` per request, so installing the stub before
// the first request is enough.
globalThis.fetch = (async (input: RequestInfo | URL) => {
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
		return Response.json({ items: [], total: 0, limit: 100, offset: 0 });
	}
	return new Response("not found", { status: 404 });
}) as typeof fetch;

const env = {
	DB: database,
	ARCHIVES: createMemoryR2Bucket(),
	OFFICIAL_CATALOG_ORIGIN: OFFICIAL_ORIGIN,
	GITHUB_WEBHOOK_SECRET: "smoke-webhook-secret",
};

const failures: string[] = [];

async function expectRoute(
	path: string,
	expectedStatus: number,
	check?: (body: string) => void,
	targetEnv: Record<string, unknown> = env,
): Promise<void> {
	const response = await handleFetch(
		new Request(`https://publisher.example.test${path}`),
		targetEnv,
		undefined,
	);
	const body = await response.text();
	if (response.status !== expectedStatus) {
		failures.push(
			`${path}: expected HTTP ${expectedStatus}, got ${response.status} (${body.slice(0, 120)})`,
		);
		return;
	}
	if (check) {
		try {
			check(body);
		} catch (error) {
			failures.push(`${path}: ${(error as Error).message}`);
		}
	}
	console.log(`  ${path} -> ${response.status}`);
}

// ---- Positive routes -------------------------------------------------------

await expectRoute("/health", 200, (body) => {
	if (JSON.parse(body).ok !== true) throw new Error("ok flag missing");
});

// Dynamic catalog read face over the migrated (empty) projection.
await expectRoute("/catalog/v1/contents", 200, (body) => {
	const parsed = JSON.parse(body) as { items: unknown[]; total: number };
	if (!Array.isArray(parsed.items) || parsed.total !== 0) {
		throw new Error("expected an empty catalog projection");
	}
});

// ---- Contract failures that prove the wiring -------------------------------

// No session -> the auth plane answers the contract 401 envelope.
await expectRoute("/auth/v1/me", 401, (body) => {
	const parsed = JSON.parse(body) as { error?: { code?: string } };
	if (parsed.error?.code !== "unauthenticated") {
		throw new Error(`unexpected error code: ${parsed.error?.code}`);
	}
});

// Publisher API requires a session principal.
await expectRoute("/publisher/v1/packages", 401);

// Unknown route -> contract 404 envelope, not an uncaught exception.
await expectRoute("/definitely-not-a-route", 404, (body) => {
	const parsed = JSON.parse(body) as { error?: { code?: string } };
	if (parsed.error?.code !== "content_not_found") {
		throw new Error(`unexpected error code: ${parsed.error?.code}`);
	}
});

// A missing D1/R2 binding must surface as a handled 503, not an exception.
let noBindingOk = false;
try {
	const response = await handleFetch(
		new Request("https://publisher.example.test/health"),
		{} as Record<string, never>,
		undefined,
	);
	await response.text();
	noBindingOk = response.status === 503;
} catch {
	noBindingOk = false;
}
if (!noBindingOk) {
	failures.push(
		"missing bindings: expected a handled 503 service_unavailable response",
	);
} else {
	console.log("  missing bindings -> 503 service_unavailable");
}

// ---- S3-compatible asset backend (#1019) ------------------------------------
// No ARCHIVES binding, but a complete ASSET_S3_* set: the worker must
// select the S3 store and serve normally. The endpoint is never dialed
// for these read-only routes.
const s3Env = {
	DB: database,
	OFFICIAL_CATALOG_ORIGIN: OFFICIAL_ORIGIN,
	ASSET_S3_ENDPOINT: "https://s3.invalid.example",
	ASSET_S3_REGION: "us-west-004",
	ASSET_S3_BUCKET: "smoke-archives",
	ASSET_S3_ACCESS_KEY_ID: "smoke-access-key",
	ASSET_S3_SECRET_ACCESS_KEY: "smoke-secret-key",
	GITHUB_WEBHOOK_SECRET: "smoke-webhook-secret",
};
await expectRoute("/health", 200, undefined, s3Env);
await expectRoute("/catalog/v1/contents", 200, undefined, s3Env);

// A partial ASSET_S3_* set (missing the secret key) is not a configured
// backend: fail closed with the same 503 envelope.
const partialS3Env = { ...s3Env } as Record<string, unknown>;
delete partialS3Env.ASSET_S3_SECRET_ACCESS_KEY;
let partialOk = false;
try {
	const response = await handleFetch(
		new Request("https://publisher.example.test/health"),
		partialS3Env,
		undefined,
	);
	await response.text();
	partialOk = response.status === 503;
} catch {
	partialOk = false;
}
if (!partialOk) {
	failures.push(
		"partial ASSET_S3_* config: expected a handled 503 service_unavailable response",
	);
} else {
	console.log("  partial ASSET_S3_* -> 503 service_unavailable");
}

if (failures.length > 0) {
	console.error("publisher worker smoke: FAILED");
	for (const failure of failures) {
		console.error(`  - ${failure}`);
	}
	process.exit(1);
}

console.log("publisher worker smoke: OK");
