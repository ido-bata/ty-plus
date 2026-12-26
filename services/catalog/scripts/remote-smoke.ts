#!/usr/bin/env bun
/**
 * Remote smoke of a deployed catalog Worker against the exact manifest that
 * was deployed (expected values come from the Build Output artifact, not
 * from hand-copied constants).
 *
 * Usage:
 *
 *   bun run services/catalog/scripts/remote-smoke.ts \
 *     --origin https://ty-plus-catalog-preview.<subdomain>.workers.dev \
 *     --manifest services/catalog/.cloudflare/output/v1/workers/default/assets/catalog-manifest.json
 *
 * Verifies, against the deployed origin:
 *   - /health, search, detail (exact manifest entry match, incl. revision)
 *   - download descriptor (url/sha256/sizeBytes/revision) and the real bytes
 *     at descriptor.url hashing to the declared sha256 and size
 *   - old-revision asset path -> 404 (revision-scoped availability)
 *   - raw manifest URL and raw asset path (Static Assets direct access)
 *     -> 404 (worker-first routing: no public-judgment bypass)
 *   - unknown content / unknown route -> 404 content_not_found
 *
 * With --expect-revoked <contentId>, additionally requires that every route
 * for the given id returns 404 (proof that a revoke + redeploy took effect).
 * Exits non-zero on the first mismatch.
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		origin: { type: "string" },
		manifest: { type: "string" },
		"expect-revoked": { type: "string" },
	},
	strict: true,
});

if (!values.origin || !values.manifest) {
	console.error(
		"Usage: remote-smoke.ts --origin <url> --manifest <path> [--expect-revoked <contentId>]",
	);
	process.exit(1);
}
const ORIGIN = values.origin.replace(/\/$/, "");
const MANIFEST = values.manifest;
const EXPECT_REVOKED = values["expect-revoked"] ?? undefined;

interface ManifestEntry {
	contentId: string;
	revision: number;
	type: string;
	title: string;
	platforms: string[];
	author: { name: string };
	license: { id: string };
	files: Array<{ name: string; size: number; sha256: string }>;
	publishedAt: string;
}

const manifest = JSON.parse(await readFile(MANIFEST, "utf8")) as {
	entries: ManifestEntry[];
};

const failures: string[] = [];

async function fetchPath(path: string): Promise<Response> {
	// Deploy propagation can briefly 404 right after a deploy; retry a few
	// times before treating a non-2xx as final for positive expectations.
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const response = await fetch(`${ORIGIN}${path}`, {
				redirect: "manual",
				signal: AbortSignal.timeout(45_000),
			});
			// Retry only on 5xx/transport-level flakiness for 404s is wrong;
			// retry only 502/503/522/523/524 (propagation windows).
			if ([502, 503, 522, 523, 524].includes(response.status)) {
				await new Promise((r) => setTimeout(r, 5000));
				continue;
			}
			return response;
		} catch (error) {
			if (attempt === 4) {
				failures.push(`${path}: fetch failed: ${String(error)}`);
				throw new Error("transport");
			}
			await new Promise((r) => setTimeout(r, 5000));
		}
	}
	throw new Error("unreachable");
}

async function expectStatus(
	path: string,
	expectedStatus: number,
	label: string,
): Promise<Response | null> {
	try {
		const response = await fetchPath(path);
		if (response.status !== expectedStatus) {
			failures.push(
				`${label}: ${path} — expected HTTP ${expectedStatus}, got ${response.status}`,
			);
			return null;
		}
		console.log(`  ${label}: ${path} -> ${response.status}`);
		return response;
	} catch (error) {
		if ((error as Error).message !== "transport") throw error;
		return null;
	}
}

// ---- Positive routes -------------------------------------------------------

await expectStatus("/health", 200, "health");
const search = await expectStatus(
	"/catalog/v1/contents?limit=100",
	200,
	"search",
);
if (search) {
	const body = (await search.json()) as {
		items: ManifestEntry[];
		total: number;
		limit: number;
		offset: number;
	};
	const expected = manifest.entries.length;
	if (body.total !== expected || body.items.length !== expected) {
		failures.push(
			`search: total=${body.total} items=${body.items.length}, manifest has ${expected}`,
		);
	}
	// Published order is publishedAt desc, contentId asc — stable contract.
	const expectedIds = [...manifest.entries]
		.sort((a, b) =>
			a.publishedAt === b.publishedAt
				? a.contentId < b.contentId
					? -1
					: 1
				: a.publishedAt < b.publishedAt
					? 1
					: -1,
		)
		.map((e) => e.contentId);
	const actualIds = body.items.map((e) => e.contentId);
	if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
		failures.push(
			`search order: expected [${expectedIds}], got [${actualIds}]`,
		);
	}
}

for (const entry of manifest.entries) {
	const detail = await expectStatus(
		`/catalog/v1/contents/${entry.contentId}`,
		200,
		"detail",
	);
	if (detail) {
		const body = (await detail.json()) as ManifestEntry;
		if (body.revision !== entry.revision) {
			failures.push(
				`detail ${entry.contentId}: revision ${body.revision} != manifest ${entry.revision}`,
			);
		}
		if (JSON.stringify(body) !== JSON.stringify(entry)) {
			failures.push(
				`detail ${entry.contentId}: body does not exactly match the manifest entry`,
			);
		}
	}

	const file = entry.files[0];
	const descriptor = await expectStatus(
		`/catalog/v1/contents/${entry.contentId}/download`,
		200,
		"descriptor",
	);
	if (descriptor) {
		const body = (await descriptor.json()) as {
			url: string;
			sha256: string;
			sizeBytes: number;
			revision: number;
		};
		if (body.sha256 !== file.sha256 || body.sizeBytes !== file.size) {
			failures.push(
				`descriptor ${entry.contentId}: sha256/sizeBytes do not match the manifest`,
			);
		}
		if (body.revision !== entry.revision) {
			failures.push(`descriptor ${entry.contentId}: revision mismatch`);
		}
		if (!body.url.startsWith(`${ORIGIN}/assets/`)) {
			failures.push(
				`descriptor ${entry.contentId}: unexpected url ${body.url}`,
			);
		}

		// Real bytes: fetch the descriptor URL and verify integrity.
		const bytesResponse = await expectStatus(
			body.url.replace(ORIGIN, ""),
			200,
			"asset",
		);
		if (bytesResponse) {
			const bytes = new Uint8Array(await bytesResponse.arrayBuffer());
			const digest = await crypto.subtle.digest("SHA-256", bytes);
			const actual = [...new Uint8Array(digest)]
				.map((b) => b.toString(16).padStart(2, "0"))
				.join("");
			if (actual !== file.sha256) {
				failures.push(
					`asset ${entry.contentId}: sha256 mismatch (declared ${file.sha256}, got ${actual})`,
				);
			}
			if (bytes.length !== file.size) {
				failures.push(
					`asset ${entry.contentId}: size mismatch (declared ${file.size}, got ${bytes.length})`,
				);
			}
		}

		// Old revision must not be deliverable (use a definitely-stale number).
		await expectStatus(
			`/assets/${entry.contentId}/r${entry.revision + 5}/${file.name}`,
			404,
			"stale-revision",
		);

		// Raw Static Assets paths must not bypass the Worker's public judgment.
		await expectStatus(`/catalog-manifest.json`, 404, "raw-manifest-url");
		await expectStatus(
			`/assets/../catalog-manifest.json`,
			404,
			"raw-manifest-traversal",
		);
	}
}

// Unknown content and unknown route share the indistinguishable 404.
const unknown = await expectStatus(
	"/catalog/v1/contents/definitely-not-published",
	404,
	"unknown-content",
);
if (unknown) {
	const body = (await unknown.json()) as { error: { code: string } };
	if (body.error.code !== "content_not_found") {
		failures.push(`unknown-content: error code ${body.error.code}`);
	}
}
await expectStatus("/nonexistent-catalog-route", 404, "unknown-route");

// Revocation proof: after a revoke + redeploy, every route for the id is 404.
if (EXPECT_REVOKED) {
	for (const path of [
		`/catalog/v1/contents/${EXPECT_REVOKED}`,
		`/catalog/v1/contents/${EXPECT_REVOKED}/download`,
	]) {
		await expectStatus(path, 404, "revoked");
	}
}

if (failures.length > 0) {
	console.error(`catalog remote smoke: FAILED (${failures.length})`);
	for (const failure of failures) {
		console.error(`  - ${failure}`);
	}
	process.exit(1);
}

console.log(
	`catalog remote smoke: OK — ${ORIGIN} (manifest: ${manifest.entries.length} entries)`,
);
