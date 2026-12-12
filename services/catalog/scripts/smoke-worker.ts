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
 * route / revoked-style stale revision / missing binding).
 *
 * Scope note: this proves the Worker wiring against the stub binding only.
 * The real binding path (workerd + real manifest/assets) is proven by the
 * deploy pipeline (catalog-deploy.yml) against the deployed Worker URL.
 * Exits non-zero on the first mismatch.
 */
const bundleUrl = new URL("../dist/worker.js", import.meta.url);
const worker = (await import(bundleUrl.href)).default as {
	fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response>;
};
const handleFetch = worker.fetch;

// The Worker verifies served bytes against the manifest's declared sha256
// (#989 integrity guard), so the smoke manifest must declare the real digest
// of the fixture bytes.
async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

const fixtureBytes = "asset-bytes";
const fixtureSha256 = await sha256Hex(fixtureBytes);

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
			files: [
				{
					name: "preset.json",
					size: fixtureBytes.length,
					sha256: fixtureSha256,
				},
			],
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
				return new Response(fixtureBytes);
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

// ---- Positive routes -------------------------------------------------------

await expectRoute("/health", 200, (body) => {
	if (JSON.parse(body).ok !== true) throw new Error("ok flag missing");
});
await expectRoute("/catalog/v1/contents", 200, (body) => {
	const parsed = JSON.parse(body) as { items: unknown[]; total: number };
	if (parsed.items.length !== 1 || parsed.total !== 1) {
		throw new Error("search did not return the smoke entry");
	}
});
await expectRoute("/catalog/v1/contents/smoke-preset", 200);
await expectRoute("/catalog/v1/contents/smoke-preset/download", 200, (body) => {
	const parsed = JSON.parse(body) as { url: string; sha256: string };
	if (!parsed.url.includes("/assets/smoke-preset/")) {
		throw new Error(`unexpected descriptor url: ${parsed.url}`);
	}
});
await expectRoute("/assets/smoke-preset/r2/preset.json", 200, (body) => {
	if (body !== fixtureBytes) throw new Error("asset bytes mismatch");
});

// ---- Negative controls -----------------------------------------------------
// Each of these must stay a failure: a smoke that passes on a broken deploy
// is worse than no smoke.

// Unknown content: 404 with the catalog error contract.
await expectRoute("/catalog/v1/contents/missing-entry", 404);

// A non-current revision must not be deliverable even if the manifest id
// matches (#989: revision-scoped availability).
await expectRoute("/assets/smoke-preset/r1/preset.json", 404);

// A request for a file that is not in the manifest must be rejected, not
// passed through to whatever the asset tree happens to contain.
await expectRoute("/assets/smoke-preset/r2/missing-file.json", 404);

// Digest mismatch must fail closed: the served bytes are not what the
// manifest declared, so the integrity guard responds 5xx rather than
// delivering unverified bytes.
const tamperedEnv = {
	ASSETS: {
		fetch: async (request: Request): Promise<Response> => {
			const path = new URL(request.url).pathname;
			if (path === "/catalog-manifest.json") {
				return new Response(JSON.stringify(manifest), {
					headers: { "content-type": "application/json" },
				});
			}
			// Same route shape, but the bytes are corrupt.
			if (path.endsWith("/preset.json")) {
				return new Response("tampered-bytes", { status: 200 });
			}
			return new Response("not found", { status: 404 });
		},
	},
};
const tampered = await handleFetch(
	new Request(
		"https://catalog.example.test/assets/smoke-preset/r2/preset.json",
	),
	tamperedEnv,
	undefined,
);
await tampered.text();
if (tampered.status === 200) {
	failures.push(
		"tampered asset: worker returned 200 for bytes that do not match the declared sha256",
	);
} else {
	console.log("  tampered asset -> rejected (fail closed)");
}

// A missing ASSETS binding must surface as a handled 503, not an uncaught
// exception escaping the Worker.
const noBindingWorker = worker.fetch as (
	request: Request,
	env: Record<string, never>,
	ctx: unknown,
) => Promise<Response>;
let noBindingOk = false;
try {
	const response = await noBindingWorker(
		new Request("https://catalog.example.test/health"),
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
		"missing ASSETS binding: expected a handled 503 service_unavailable response",
	);
} else {
	console.log("  missing binding -> 503 service_unavailable");
}

if (failures.length > 0) {
	console.error("catalog worker smoke: FAILED");
	for (const failure of failures) {
		console.error(`  - ${failure}`);
	}
	process.exit(1);
}

console.log("catalog worker smoke: OK");
