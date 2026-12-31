import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadContractValidators } from "../contract/api";
import {
	CATALOG_SHA256_PATTERN,
	type CatalogEntry,
	type CatalogManifest,
	type CatalogSearchResponse,
	type DownloadDescriptor,
} from "../contract/types";
import { publishCatalog } from "../publish";
import { createFsAssetSource } from "./local-assets";
import { createCatalogHandler } from "./router";

/**
 * End-to-end local flow per #982 acceptance proof:
 * publish -> search -> detail -> download -> real file bytes -> sha256/size
 * match -> revoke -> every endpoint denies with the indistinguishable 404.
 */

const ORIGIN = "https://catalog.example.test";

interface Fixture {
	contentId: string;
	entry: Record<string, unknown>;
	files: Record<string, string>;
	draft?: boolean;
	revoked?: boolean;
}

function writeFixture(dir: string, fixture: Fixture): Promise<void> {
	const { contentId, entry, files, draft, revoked } = fixture;
	const entryBody: Record<string, unknown> = { ...entry };
	if (draft) entryBody.draft = true;
	if (revoked) entryBody.revoked = true;
	return (async () => {
		await mkdir(join(dir, contentId, "assets"), { recursive: true });
		await writeFile(
			join(dir, contentId, "entry.json"),
			JSON.stringify(entryBody, null, "\t"),
			"utf8",
		);
		for (const [name, bytes] of Object.entries(files)) {
			await writeFile(join(dir, contentId, "assets", name), bytes, "utf8");
		}
	})();
}

function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	return crypto.subtle.digest("SHA-256", bytes).then((digest) => {
		const view = new DataView(digest);
		let hex = "";
		for (let i = 0; i < digest.byteLength; i++) {
			hex += view.getUint8(i).toString(16).padStart(2, "0");
		}
		return hex;
	});
}

async function json(response: Response): Promise<unknown> {
	return response.json();
}

describe("catalog service local flow", () => {
	let rootDir: string;
	let contentsDir: string;
	let outDir: string;

	beforeAll(async () => {
		rootDir = await mkdtemp(join(tmpdir(), "ty-plus-catalog-"));
		contentsDir = join(rootDir, "contents");
		outDir = join(rootDir, "dist");

		// Two published entries with different publishedAt values, one draft,
		// one revoked, one future-dated — only the first two may surface.
		const vintageBytes = "vintage-film-look-payload-v2";
		const lowerBytes = "lower-third-pack-payload";
		await Promise.all([
			writeFixture(contentsDir, {
				contentId: "vintage-film-look",
				entry: {
					contentId: "vintage-film-look",
					revision: 2,
					type: "preset",
					title: "Vintage Film Look",
					description: "Film-emulation color preset set.",
					category: "color",
					tags: ["film", "color"],
					platforms: ["after-effects"],
					author: { name: "ty-plus", url: "https://ty-plus.example/docs" },
					license: { id: "MIT" },
					files: [
						{
							name: "vintage-film-look.zip",
							size: vintageBytes.length,
							sha256: await sha256Hex(new TextEncoder().encode(vintageBytes)),
						},
					],
					publishedAt: "2026-12-01T00:00:00Z",
				},
				files: { "vintage-film-look.zip": vintageBytes },
			}),
			writeFixture(contentsDir, {
				contentId: "lower-third-pack",
				entry: {
					contentId: "lower-third-pack",
					revision: 1,
					type: "plugin",
					title: "Lower Third Pack",
					category: "title",
					tags: ["title", "LOWER"],
					platforms: ["after-effects"],
					author: { name: "ty-plus" },
					license: { id: "MIT" },
					files: [
						{
							name: "lower-third-pack.zip",
							size: lowerBytes.length,
							sha256: await sha256Hex(new TextEncoder().encode(lowerBytes)),
						},
					],
					publishedAt: "2026-11-20T00:00:00Z",
				},
				files: { "lower-third-pack.zip": lowerBytes },
			}),
			writeFixture(contentsDir, {
				contentId: "draft-script",
				entry: {
					contentId: "draft-script",
					revision: 1,
					type: "script",
					title: "Draft Script",
					platforms: ["after-effects"],
					author: { name: "ty-plus" },
					license: { id: "MIT" },
					files: [
						{ name: "draft-script.zip", size: 3, sha256: "a".repeat(64) },
					],
					publishedAt: "2026-12-02T00:00:00Z",
				},
				files: { "draft-script.zip": "abc" },
				draft: true,
			}),
			writeFixture(contentsDir, {
				contentId: "revoked-pack",
				entry: {
					contentId: "revoked-pack",
					revision: 1,
					type: "footage",
					title: "Revoked Pack",
					platforms: ["after-effects"],
					author: { name: "ty-plus" },
					license: { id: "MIT" },
					files: [
						{ name: "revoked-pack.zip", size: 3, sha256: "b".repeat(64) },
					],
					publishedAt: "2026-11-30T00:00:00Z",
				},
				files: { "revoked-pack.zip": "bbb" },
				revoked: true,
			}),
			writeFixture(contentsDir, {
				contentId: "future-pack",
				entry: {
					contentId: "future-pack",
					revision: 1,
					type: "preset",
					title: "Future Pack",
					platforms: ["after-effects"],
					author: { name: "ty-plus" },
					license: { id: "MIT" },
					files: [{ name: "future-pack.zip", size: 3, sha256: "c".repeat(64) }],
					publishedAt: "2999-01-01T00:00:00Z",
				},
				files: { "future-pack.zip": "ccc" },
			}),
		]);
	});

	afterAll(async () => {
		await rm(rootDir, { recursive: true, force: true });
	});

	async function publishAndBuildHandler() {
		const result = await publishCatalog({
			contentsDir,
			outDir,
			now: new Date("2026-12-15T00:00:00Z"),
		});
		if (!result.ok) {
			throw new Error(`publish failed: ${JSON.stringify(result.issues)}`);
		}
		const manifest = JSON.parse(
			await readFile(join(outDir, "catalog-manifest.json"), "utf8"),
		) as CatalogManifest;
		return createCatalogHandler({
			manifest,
			assets: createFsAssetSource(join(outDir, "assets")),
		});
	}

	it("publishes only validated entries and excludes draft/revoked/future ones", async () => {
		const result = await publishCatalog({
			contentsDir,
			outDir,
			now: new Date("2026-12-15T00:00:00Z"),
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const publishedIds = result.manifest.entries.map(
			(entry) => entry.contentId,
		);
		expect(publishedIds).toEqual(["lower-third-pack", "vintage-film-look"]);
	});

	it("serves health, search, detail and download per the v1 contract", async () => {
		const handler = await publishAndBuildHandler();
		const validators = loadContractValidators();

		const health = await handler(new Request(`${ORIGIN}/health`));
		expect(health.status).toBe(200);
		expect(await json(health)).toEqual({ ok: true });

		const search = await handler(new Request(`${ORIGIN}/catalog/v1/contents`));
		expect(search.status).toBe(200);
		const searchBody = (await json(search)) as CatalogSearchResponse;
		expect(validators.searchResponse(searchBody)).toBe(true);
		expect(searchBody.total).toBe(2);
		expect(searchBody.limit).toBe(50);
		expect(searchBody.offset).toBe(0);
		// publishedAt desc ordering.
		expect(searchBody.items.map((entry) => entry.contentId)).toEqual([
			"vintage-film-look",
			"lower-third-pack",
		]);

		const detail = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/vintage-film-look`),
		);
		expect(detail.status).toBe(200);
		const detailBody = (await json(detail)) as CatalogEntry;
		expect(validators.entry(detailBody)).toBe(true);
		expect(detailBody.contentId).toBe("vintage-film-look");
		expect(detailBody.revision).toBe(2);
		expect("draft" in detailBody).toBe(false);
		expect("revoked" in detailBody).toBe(false);

		const download = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/vintage-film-look/download`),
		);
		expect(download.status).toBe(200);
		const descriptor = (await json(download)) as DownloadDescriptor;
		expect(validators.downloadDescriptor(descriptor)).toBe(true);
		expect(descriptor.url).toBe(
			`${ORIGIN}/assets/vintage-film-look/r2/vintage-film-look.zip`,
		);
		expect(descriptor.fileName).toBe("vintage-film-look.zip");
		expect(descriptor.revision).toBe(2);
		expect(descriptor.sha256).toMatch(CATALOG_SHA256_PATTERN);
	});

	it("filters by q, category, tag and platform, and pages deterministically", async () => {
		const handler = await publishAndBuildHandler();

		const qHit = (await json(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents?q=VINTAGE`)),
		)) as CatalogSearchResponse;
		expect(qHit.items.map((entry) => entry.contentId)).toEqual([
			"vintage-film-look",
		]);
		const qMiss = (await json(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents?q=notthere`)),
		)) as CatalogSearchResponse;
		expect(qMiss.total).toBe(0);
		expect(qMiss.items).toEqual([]);

		const byCategory = (await json(
			await handler(
				new Request(`${ORIGIN}/catalog/v1/contents?category=color`),
			),
		)) as CatalogSearchResponse;
		expect(byCategory.total).toBe(1);
		const byTag = (await json(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents?tag=film`)),
		)) as CatalogSearchResponse;
		expect(byTag.total).toBe(1);
		const byPlatform = (await json(
			await handler(
				new Request(`${ORIGIN}/catalog/v1/contents?platform=after-effects`),
			),
		)) as CatalogSearchResponse;
		expect(byPlatform.total).toBe(2);

		const paged = (await json(
			await handler(
				new Request(`${ORIGIN}/catalog/v1/contents?limit=1&offset=1`),
			),
		)) as CatalogSearchResponse;
		expect(paged.total).toBe(2);
		expect(paged.items.map((entry) => entry.contentId)).toEqual([
			"lower-third-pack",
		]);
		const beyond = (await json(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents?offset=99`)),
		)) as CatalogSearchResponse;
		expect(beyond.items).toEqual([]);
		expect(beyond.total).toBe(2);

		// Unknown parameters are ignored per api-contract.md.
		const unknownParam = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents?notInContract=1`),
		);
		expect(unknownParam.status).toBe(200);
	});

	it("rejects invalid limit/offset with 400 invalid_parameter", async () => {
		const handler = await publishAndBuildHandler();
		for (const query of [
			"limit=0",
			"limit=101",
			"limit=abc",
			"limit=1.5",
			"limit=-5",
			"offset=-1",
			"offset=abc",
		]) {
			const response = await handler(
				new Request(`${ORIGIN}/catalog/v1/contents?${query}`),
			);
			expect(response.status, query).toBe(400);
			const body = (await json(response)) as { error: { code: string } };
			expect(body.error.code, query).toBe("invalid_parameter");
		}
	});

	it("returns the real file bytes whose sha256 and size match the descriptor", async () => {
		const handler = await publishAndBuildHandler();
		const descriptor = (await json(
			await handler(
				new Request(`${ORIGIN}/catalog/v1/contents/lower-third-pack/download`),
			),
		)) as DownloadDescriptor;

		const asset = await handler(new Request(descriptor.url));
		expect(asset.status).toBe(200);
		const bytes = new Uint8Array(await asset.arrayBuffer());
		expect(bytes.byteLength).toBe(descriptor.sizeBytes);
		await expect(sha256Hex(bytes)).resolves.toBe(descriptor.sha256);
		expect(asset.headers.get("cache-control")).toContain("immutable");
		expect(asset.headers.get("etag")).toBe(`"${descriptor.sha256}"`);
	});

	it("denies every endpoint for revoked content with the same indistinguishable 404", async () => {
		// Mark the entry revoked by rewriting its entry.json with the revoked flag.
		const entryPath = join(contentsDir, "vintage-film-look", "entry.json");
		const entry = JSON.parse(await readFile(entryPath, "utf8")) as Record<
			string,
			unknown
		>;
		entry.revoked = true;
		await writeFile(entryPath, JSON.stringify(entry, null, "\t"), "utf8");

		const handler = await publishAndBuildHandler();

		const search = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents?q=vintage`),
		);
		// Revoked content simply disappears from the listing: search stays 200
		// with an empty result set; only the id-addressed endpoints return 404.
		expect(search.status).toBe(200);
		const searchBody = (await json(search)) as CatalogSearchResponse;
		expect(loadContractValidators().searchResponse(searchBody)).toBe(true);
		expect(searchBody.items).toEqual([]);
		expect(searchBody.total).toBe(0);
		const detail = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/vintage-film-look`),
		);
		const download = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/vintage-film-look/download`),
		);
		const asset = await handler(
			new Request(
				`${ORIGIN}/assets/vintage-film-look/r2/vintage-film-look.zip`,
			),
		);
		for (const response of [detail, download, asset]) {
			expect(response.status).toBe(404);
			const body = (await json(response)) as { error: { code: string } };
			expect(body.error.code).toBe("content_not_found");
		}

		// Unknown, draft and revoked ids are indistinguishable.
		const unknown = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/never-existed`),
		);
		const draft = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/draft-script`),
		);
		const revoked = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents/vintage-film-look`),
		);
		const unknownBody = JSON.stringify(await json(unknown));
		expect(JSON.stringify(await json(draft))).toBe(unknownBody);
		expect(JSON.stringify(await json(revoked))).toBe(unknownBody);
	});

	it("refuses asset path traversal and malformed asset paths", async () => {
		const handler = await publishAndBuildHandler();

		// Percent-encoded traversal must never escape the assets root.
		const encoded = await handler(
			new Request(
				`${ORIGIN}/assets/vintage-film-look/r2/..%2F..%2F..%2Fcatalog-manifest.json`,
			),
		);
		expect(encoded.status).toBe(400);
		expect(await encoded.text()).not.toContain("generatedAt");

		const dotDot = await handler(
			new Request(
				`${ORIGIN}/assets/vintage-film-look/r2/..%2Fvintage-film-look.zip`,
			),
		);
		expect(dotDot.status).toBe(400);

		// Plain ".." is collapsed by Request URL normalization before the
		// handler sees it, so it degrades to a route miss (404) rather than
		// the file-name pattern's 400. Backslash forms are refused by the
		// file-name pattern itself.
		const plainDotDot = await handler(
			new Request(`${ORIGIN}/assets/vintage-film-look/r2/..`),
		);
		expect([400, 404]).toContain(plainDotDot.status);
		const backslash = await handler(
			new Request(
				`${ORIGIN}/assets/vintage-film-look/r2/foo%5C..%5C..%5Cbar.zip`,
			),
		);
		expect(backslash.status).toBe(400);

		// Bad revision / bad slug / wrong segment counts.
		expect(
			(
				await handler(
					new Request(`${ORIGIN}/assets/vintage-film-look/r0/x.zip`),
				)
			).status,
		).toBe(400);
		expect(
			(await handler(new Request(`${ORIGIN}/assets/Vintage-Film/r2/x.zip`)))
				.status,
		).toBe(400);
		expect(
			(await handler(new Request(`${ORIGIN}/assets/vintage-film-look/r2`)))
				.status,
		).toBe(404);
	});

	it("answers 405 for non-GET methods and 404 for unknown routes", async () => {
		const handler = await publishAndBuildHandler();
		const post = await handler(
			new Request(`${ORIGIN}/catalog/v1/contents`, { method: "POST" }),
		);
		expect(post.status).toBe(405);
		const body = (await json(post)) as { error: { code: string } };
		expect(body.error.code).toBe("method_not_allowed");
		expect((await handler(new Request(`${ORIGIN}/unknown`))).status).toBe(404);
	});

	it("does not modify the previous output when any entry fails validation", async () => {
		const handler = await publishAndBuildHandler();
		const manifestBefore = await readFile(
			join(outDir, "catalog-manifest.json"),
			"utf8",
		);

		// Corrupt one entry (size mismatch).
		const badDir = join(contentsDir, "broken-pack");
		await mkdir(join(badDir, "assets"), { recursive: true });
		await writeFile(
			join(badDir, "entry.json"),
			JSON.stringify({
				contentId: "broken-pack",
				revision: 1,
				type: "preset",
				title: "Broken Pack",
				platforms: ["after-effects"],
				author: { name: "ty-plus" },
				license: { id: "MIT" },
				files: [{ name: "broken-pack.zip", size: 999, sha256: "d".repeat(64) }],
				publishedAt: "2026-12-10T00:00:00Z",
			}),
			"utf8",
		);
		await writeFile(
			join(badDir, "assets", "broken-pack.zip"),
			"actual-bytes",
			"utf8",
		);

		const result = await publishCatalog({
			contentsDir,
			outDir,
			now: new Date("2026-12-15T00:00:00Z"),
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.issues.length).toBeGreaterThan(0);

		// The published state is untouched: same manifest bytes, and the
		// delivery face built from it keeps answering as before.
		expect(await readFile(join(outDir, "catalog-manifest.json"), "utf8")).toBe(
			manifestBefore,
		);
		const after = await handler(new Request(`${ORIGIN}/catalog/v1/contents`));
		expect(after.status).toBe(200);
		const body = (await json(after)) as CatalogSearchResponse;
		expect(body.items.map((entry) => entry.contentId)).toEqual([
			"lower-third-pack",
		]);

		// No half-written staging state is left behind.
		await expect(readFile(`${outDir}.staging`, "utf8")).rejects.toThrow();
		await expect(readFile(`${outDir}.previous`, "utf8")).rejects.toThrow();

		await rm(badDir, { recursive: true, force: true });
	});
});

describe("asset route revision and integrity guards (#989)", () => {
	const BYTES = "current-revision-bytes";

	async function buildHandler(
		entry: CatalogEntry,
		assetBytes: string,
	): Promise<(request: Request) => Promise<Response>> {
		return createCatalogHandler({
			manifest: {
				version: 1,
				generatedAt: "2026-12-12T00:00:00Z",
				entries: [entry],
			},
			assets: {
				get: async () => new Uint8Array(new TextEncoder().encode(assetBytes)),
			},
		});
	}

	it("serves only the manifest's current revision", async () => {
		const sha = await sha256Hex(new TextEncoder().encode(BYTES));
		const entry: CatalogEntry = {
			contentId: "guard-entry",
			revision: 3,
			type: "preset",
			title: "guard-entry",
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [{ name: "guard-entry.zip", size: BYTES.length, sha256: sha }],
			publishedAt: "2026-12-01T00:00:00Z",
		};
		const handler = await buildHandler(entry, BYTES);
		const current = await handler(
			new Request(`${ORIGIN}/assets/guard-entry/r3/guard-entry.zip`),
		);
		expect(current.status).toBe(200);

		for (const path of [
			`${ORIGIN}/assets/guard-entry/r2/guard-entry.zip`,
			`${ORIGIN}/assets/guard-entry/r4/guard-entry.zip`,
		]) {
			const stale = await handler(new Request(path));
			expect(stale.status).toBe(404);
			expect((await json(stale)) as { error: { code: string } }).toMatchObject({
				error: { code: "content_not_found" },
			});
			expect(stale.headers.get("cache-control")).toBe("no-store");
		}
	});

	it("fails closed when the served bytes do not match the declared sha256", async () => {
		const sha = await sha256Hex(new TextEncoder().encode(BYTES));
		const entry: CatalogEntry = {
			contentId: "integrity-entry",
			revision: 1,
			type: "preset",
			title: "integrity-entry",
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [{ name: "integrity-entry.zip", size: BYTES.length, sha256: sha }],
			publishedAt: "2026-12-01T00:00:00Z",
		};
		const handler = await buildHandler(
			entry,
			"bytes-that-were-replaced-by-a-stale-deploy",
		);
		const response = await handler(
			new Request(`${ORIGIN}/assets/integrity-entry/r1/integrity-entry.zip`),
		);
		expect(response.status).toBe(500);
		expect((await json(response)) as { error: { code: string } }).toMatchObject(
			{
				error: { code: "internal_error" },
			},
		);
		expect(response.headers.get("cache-control")).toBe("no-store");
	});
});

describe("external-listing audience opt-in (Issue #1188)", () => {
	const LISTING_ENTRY: CatalogEntry = {
		contentId: "external-tool",
		revision: 1,
		type: "script",
		title: "External Tool",
		platforms: ["after-effects"],
		author: { name: "Presenter" },
		license: { id: "MIT" },
		files: [],
		listing: {
			relation: "author",
			canonicalUrl: "https://example.com/tools/external-tool",
			targets: [{ url: "https://example.com/tools/external-tool/get" }],
		},
		publishedAt: "2026-12-02T00:00:00Z",
	};
	const ARCHIVE_ENTRY: CatalogEntry = {
		contentId: "archive-pack",
		revision: 1,
		type: "preset",
		title: "Archive Pack",
		platforms: ["after-effects"],
		author: { name: "ty-plus" },
		license: { id: "MIT" },
		files: [
			{
				name: "archive-pack.zip",
				size: 3,
				sha256: "e".repeat(64),
			},
		],
		publishedAt: "2026-12-01T00:00:00Z",
	};

	function listingHandler(): (request: Request) => Promise<Response> {
		return createCatalogHandler({
			manifest: {
				version: 1,
				generatedAt: "2026-12-15T00:00:00Z",
				entries: [LISTING_ENTRY, ARCHIVE_ENTRY],
			},
			assets: { get: async () => null },
		});
	}

	it("excludes listings from search items and total by default", async () => {
		const handler = listingHandler();
		const body = (await json(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents`)),
		)) as CatalogSearchResponse;
		expect(body.total).toBe(1);
		expect(body.items.map((entry) => entry.contentId)).toEqual([
			"archive-pack",
		]);
	});

	it("includes listings in search when include=external-listings", async () => {
		const handler = listingHandler();
		const body = (await json(
			await handler(
				new Request(`${ORIGIN}/catalog/v1/contents?include=external-listings`),
			),
		)) as CatalogSearchResponse;
		expect(body.total).toBe(2);
		expect(body.items.map((entry) => entry.contentId)).toEqual([
			"external-tool",
			"archive-pack",
		]);
	});

	it("hides listing detail behind the same 404 unless opted in", async () => {
		const handler = listingHandler();
		for (const suffix of ["", "?include=other-token"]) {
			const response = await handler(
				new Request(`${ORIGIN}/catalog/v1/contents/external-tool${suffix}`),
			);
			expect(response.status).toBe(404);
		}
		const opted = await handler(
			new Request(
				`${ORIGIN}/catalog/v1/contents/external-tool?include=external-listings`,
			),
		);
		expect(opted.status).toBe(200);
		expect(((await json(opted)) as CatalogEntry).listing?.relation).toBe(
			"author",
		);
	});

	it("keeps /download and /assets/* at 404 for listings in both modes", async () => {
		const handler = listingHandler();
		for (const suffix of ["", "?include=external-listings"]) {
			const download = await handler(
				new Request(
					`${ORIGIN}/catalog/v1/contents/external-tool/download${suffix}`,
				),
			);
			expect(download.status).toBe(404);
			const asset = await handler(
				new Request(
					`${ORIGIN}/assets/external-tool/r1/external-tool.zip${suffix}`,
				),
			);
			expect(asset.status).toBe(404);
		}
	});
});
