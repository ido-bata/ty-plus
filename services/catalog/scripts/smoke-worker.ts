#!/usr/bin/env bun
/**
 * Local smoke of the bundled catalog Worker (no network, no deploy).
 *
 * Usage:
 *
 *   bun run services/catalog/scripts/smoke-worker.ts
 *
 * Imports `dist/worker.js`, installs a stub Static Assets binding with a
 * minimal manifest + one asset, and exercises the delivery routes end to end
 * (health / search / detail / download descriptor / asset bytes / unknown
 * route). Exits non-zero on the first mismatch.
 */
const bundleUrl = new URL("../dist/worker.js", import.meta.url);
const worker = (await import(bundleUrl.href)).default as {
	fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response>;
};
const handleFetch = worker.fetch;

interface SmokeManifest {
	entries: Array<{
		contentId: string;
		revision: number;
		type: string;
		title: string;
		platforms: string[];
		author: { name: string };
		license: { id: string };
		files: Array<{ name: string; size: number; sha256: string }>;
		publishedAt: string;
	}>;
}

const manifest: SmokeManifest = {
	entries: [
		{
			contentId: "smoke-preset",
			revision: 2,
			type: "preset",
			title: "Smoke preset",
			platforms: ["after-effects"],
			author: { name: "smoke" },
			license: { id: "MIT" },
			files: [{ name: "preset.json", size: 11, sha256: "a".repeat(64) }],
			publishedAt: "2026-01-01T00:00:00Z",
		},
	],
};

// The handler contract itself (`createCatalogHandler`) is covered by
// src/handler.test.ts; here the same fixture bytes back the ASSETS stub so
// the smoke proves the Worker wiring end to end.
const env = {
	ASSETS: {
		fetch: async (request: Request): Promise<Response> => {
			const path = new URL(request.url).pathname;
			if (path === "/catalog-manifest.json") {
				return new Response(JSON.stringify(manifest), {
					headers: { "content-type": "application/json" },
				});
			}
			if (path.endsWith("/preset.json")) {
				return new Response("asset-bytes");
			}
			return new Response("not found", { status: 404 });
		},
	},
};

const failures: string[] = [];

async function expectRoute(
	path: string,
	expectedStatus: number,
	check?: (body: string) => void,
): Promise<void> {
	const response = await handleFetch(
		new Request(`https://catalog.example.test${path}`),
		env,
		undefined,
	);
	const body = await response.text();
	if (response.status !== expectedStatus) {
		failures.push(
			`${path}: expected HTTP ${expectedStatus}, got ${response.status}`,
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

expectRoute("/health", 200, (body) => {
	if (JSON.parse(body).ok !== true) throw new Error("ok flag missing");
});
expectRoute("/catalog/v1/contents", 200, (body) => {
	const parsed = JSON.parse(body) as { items: unknown[]; total: number };
	if (parsed.items.length !== 1 || parsed.total !== 1) {
		throw new Error("search did not return the smoke entry");
	}
});
expectRoute("/catalog/v1/contents/smoke-preset", 200);
expectRoute("/catalog/v1/contents/smoke-preset/download", 200, (body) => {
	const parsed = JSON.parse(body) as { url: string; sha256: string };
	if (!parsed.url.includes("/assets/smoke-preset/")) {
		throw new Error(`unexpected descriptor url: ${parsed.url}`);
	}
});
expectRoute("/assets/smoke-preset/r2/preset.json", 200, (body) => {
	if (body !== "asset-bytes") throw new Error("asset bytes mismatch");
});
expectRoute("/catalog/v1/contents/missing-entry", 404);

if (failures.length > 0) {
	console.error("catalog worker smoke: FAILED");
	for (const failure of failures) {
		console.error(`  - ${failure}`);
	}
	process.exit(1);
}

console.log("catalog worker smoke: OK");
