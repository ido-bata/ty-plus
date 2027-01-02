import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CatalogRepo } from "../contract/ports";
import type {
	CatalogEntry,
	ReportRecord,
	TyPlusManifest,
} from "../contract/types";
import { createMemoryAssetStore, createR2AssetStore } from "./asset-store";
import { SqlCatalogRepo } from "./catalog-repo";
import { CompositeCatalogRepo } from "./composite";
import { type PackageRow, SqlPackageRepo } from "./package-repo";
import { createInMemoryCatalogDb } from "./sqlite";

const MIGRATION_SQL = [
	"0002_dynamic_catalog.sql",
	"0003_publish_concurrency.sql",
	"0005_listings.sql",
	"0006_work_links.sql",
	"0007_consent_version_change.sql",
]
	.map((file) =>
		readFileSync(
			new URL(`../../../publisher/migrations/${file}`, import.meta.url),
			"utf8",
		),
	)
	.join("\n");

function makeStack() {
	const { executor: sql } = createInMemoryCatalogDb(MIGRATION_SQL);
	return {
		packages: new SqlPackageRepo(sql),
		catalog: new SqlCatalogRepo(sql),
	};
}

function draftPackage(
	packageId: string,
	contentId: string,
	creatorId: string,
	version = "1.0.0",
): PackageRow {
	const now = "2026-01-01T00:00:00Z";
	return {
		packageId,
		contentId,
		creatorId,
		version,
		status: "draft",
		title: `Title ${contentId}`,
		type: "plugin",
		source: { kind: "zip-upload" },
		createdAt: now,
		updatedAt: now,
	};
}

const MANIFEST: TyPlusManifest = {
	manifestVersion: 1,
	contentId: "grain-overlay",
	version: "1.0.0",
	type: "plugin",
	title: "Grain Overlay",
	description: "desc",
	platforms: ["after-effects"],
	license: { id: "MIT" },
	install: {},
};

function publishedRow(
	packageId: string,
	contentId: string,
	creatorId: string,
	revision: number,
	version = "1.0.0",
): PackageRow {
	return {
		...draftPackage(packageId, contentId, creatorId, version),
		status: "published",
		manifest: { ...MANIFEST, contentId, version },
		archive: {
			sha256: "a".repeat(64),
			sizeBytes: 1234,
		},
		assetKey: `assets/${contentId}/r${revision}/${contentId}-r${revision}.zip`,
		assetFileName: `${contentId}-r${revision}.zip`,
		revision,
		publishedVersion: version,
		authorName: "creator-handle",
		publishedAt: "2026-01-02T00:00:00Z",
	};
}

describe("SqlPackageRepository", () => {
	it("round-trips package records including server-side fields", async () => {
		const { packages } = makeStack();
		const row = publishedRow("pkg-1", "grain-overlay", "github-1", 3);
		await packages.createPackage(row);
		const fetched = (await packages.getPackageRow("pkg-1")) as PackageRow;
		expect(fetched.status).toBe("published");
		expect(fetched.manifest?.contentId).toBe("grain-overlay");
		expect(fetched.revision).toBe(3);
		expect(fetched.publishedVersion).toBe("1.0.0");
		expect(fetched.assetKey).toContain("/r3/");
		// The wire-facing PackageRecord omits server-side fields.
		const record = await packages.getPackage("pkg-1");
		expect(record).not.toHaveProperty("manifest");
		expect(record).not.toHaveProperty("assetKey");
	});

	it("lists by creator with pagination", async () => {
		const { packages } = makeStack();
		for (let i = 0; i < 3; i++) {
			await packages.createPackage(
				draftPackage(`pkg-${i}`, `content-${i}`, "github-1"),
			);
		}
		await packages.createPackage(
			draftPackage("pkg-other", "content-x", "github-2"),
		);
		const page = await packages.listByCreator("github-1", {
			limit: 2,
			offset: 0,
		});
		expect(page.total).toBe(3);
		expect(page.items).toHaveLength(2);
	});

	it("finds published by contentId and other published conflicts", async () => {
		const { packages } = makeStack();
		await packages.createPackage(
			publishedRow("pkg-a", "shared-id", "github-1", 1),
		);
		const found = await packages.getPublishedByContentId("shared-id");
		expect(found?.packageId).toBe("pkg-a");
		const other = await packages.findOtherPublishedByContentId(
			"shared-id",
			"pkg-b",
		);
		expect(other?.packageId).toBe("pkg-a");
		const self = await packages.findOtherPublishedByContentId(
			"shared-id",
			"pkg-a",
		);
		expect(self).toBeNull();
	});

	it("allocates monotonic revisions across history", async () => {
		const { packages } = makeStack();
		await packages.createPackage(publishedRow("pkg-a", "c1", "github-1", 1));
		const revoked = {
			...publishedRow("pkg-b", "c1", "github-1", 2),
			status: "revoked" as const,
		};
		await packages.createPackage(revoked);
		expect(await packages.nextRevision("c1")).toBe(3);
	});

	it("finds packages by GitHub source repo", async () => {
		const { packages } = makeStack();
		const pkg = {
			...draftPackage("pkg-gh", "c2", "github-1"),
			source: { kind: "github-release" as const, repo: "o/r", tag: "v1" },
		};
		await packages.createPackage(pkg);
		const found = await packages.findBySourceRepo("o/r");
		expect(found).toHaveLength(1);
		expect(found[0].source?.repo).toBe("o/r");
	});

	it("persists and lists reports", async () => {
		const { packages } = makeStack();
		const report: ReportRecord = {
			reportId: "rpt-1",
			contentId: "grain-overlay",
			reporterId: "github-2",
			reason: "spam",
			status: "open",
			createdAt: "2026-01-01T00:00:00Z",
		};
		await packages.createReport(report);
		const list = await packages.listReports({ limit: 10, offset: 0 });
		expect(list.total).toBe(1);
		expect(list.items[0].reason).toBe("spam");
		await packages.saveReport({ ...report, status: "resolved" });
		const open = await packages.listReports({
			limit: 10,
			offset: 0,
			status: "open",
		});
		expect(open.total).toBe(0);
	});
});

describe("SqlCatalogRepository", () => {
	it("serves only published entries as CatalogEntry", async () => {
		const { packages, catalog } = makeStack();
		await packages.createPackage(
			publishedRow("pkg-a", "grain-overlay", "github-1", 1),
		);
		await packages.createPackage(draftPackage("pkg-d", "draft-id", "github-1"));
		await packages.createPackage({
			...publishedRow("pkg-r", "revoked-id", "github-1", 1),
			status: "revoked",
		});

		const entry = await catalog.getEntry("grain-overlay");
		expect(entry).not.toBeNull();
		expect(entry?.creatorId).toBe("github-1");
		expect(entry?.author.name).toBe("creator-handle");
		expect(entry?.files[0].sha256).toBe("a".repeat(64));
		expect(entry?.revision).toBe(1);

		// draft / revoked / unknown are indistinguishable: all null.
		expect(await catalog.getEntry("draft-id")).toBeNull();
		expect(await catalog.getEntry("revoked-id")).toBeNull();
		expect(await catalog.getEntry("unknown-id")).toBeNull();
	});

	it("searches with contract filters, ordering and pagination", async () => {
		const { packages, catalog } = makeStack();
		const older: PackageRow = {
			...publishedRow("pkg-1", "alpha-pack", "github-1", 1),
			publishedAt: "2026-01-01T00:00:00Z",
			manifest: { ...MANIFEST, contentId: "alpha-pack", title: "Alpha Pack" },
		};
		const newer: PackageRow = {
			...publishedRow("pkg-2", "beta-pack", "github-2", 1, "2.0.0"),
			publishedAt: "2026-02-01T00:00:00Z",
			manifest: {
				...MANIFEST,
				contentId: "beta-pack",
				version: "2.0.0",
				title: "Beta Pack",
				tags: ["beta"],
			},
		};
		await packages.createPackage(older);
		await packages.createPackage(newer);

		const all = await catalog.searchEntries({ limit: 50, offset: 0 });
		expect(all.total).toBe(2);
		// publishedAt desc
		expect(all.items[0].contentId).toBe("beta-pack");

		const byTag = await catalog.searchEntries({
			limit: 50,
			offset: 0,
			tag: "beta",
		});
		expect(byTag.items.map((e) => e.contentId)).toEqual(["beta-pack"]);

		const byQ = await catalog.searchEntries({
			limit: 50,
			offset: 0,
			q: "ALPHA",
		});
		expect(byQ.items.map((e) => e.contentId)).toEqual(["alpha-pack"]);

		const page = await catalog.searchEntries({ limit: 1, offset: 1 });
		expect(page.items).toHaveLength(1);
		expect(page.total).toBe(2);
	});
});

describe("CompositeCatalogRepository", () => {
	it("merges static and dynamic planes with unified ordering", async () => {
		const { catalog } = makeStack();
		const staticEntry: CatalogEntry = {
			contentId: "official-pack",
			revision: 1,
			type: "preset",
			title: "Official",
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			files: [{ name: "f.zip", size: 1, sha256: "b".repeat(64) }],
			publishedAt: "2026-03-01T00:00:00Z",
		};
		const staticRepo: CatalogRepo = {
			getEntry: async (id) =>
				id === staticEntry.contentId ? staticEntry : null,
			searchEntries: async (query) => ({
				items: [staticEntry].slice(query.offset, query.offset + query.limit),
				total: 1,
			}),
		};
		const composite = new CompositeCatalogRepo(staticRepo, catalog);
		const result = await composite.searchEntries({ limit: 50, offset: 0 });
		expect(result.items.map((e) => e.contentId)).toContain("official-pack");
		expect(await composite.getEntry("official-pack")).not.toBeNull();
	});
});

describe("asset stores", () => {
	it("memory store round-trips objects with sha256 metadata", async () => {
		const store = createMemoryAssetStore();
		const bytes = new Uint8Array([1, 2, 3]);
		await store.put("k", bytes, { sizeBytes: 3, sha256: "c".repeat(64) });
		const head = await store.head("k");
		expect(head?.sha256).toBe("c".repeat(64));
		const got = await store.get("k");
		expect(got?.body).toEqual(bytes);
		await store.delete("k");
		expect(await store.get("k")).toBeNull();
	});

	it("R2 adapter maps bucket objects to port shapes", async () => {
		const objects = new Map<
			string,
			{ body: Uint8Array; customMetadata?: Record<string, string> }
		>();
		const bucket = {
			async get(key: string) {
				const object = objects.get(key);
				if (!object) {
					return null;
				}
				return {
					size: object.body.byteLength,
					customMetadata: object.customMetadata,
					arrayBuffer: async () =>
						object.body.buffer.slice(
							object.body.byteOffset,
							object.body.byteOffset + object.body.byteLength,
						) as ArrayBuffer,
				};
			},
			async put(
				key: string,
				value: Uint8Array,
				options?: { customMetadata?: Record<string, string> },
			) {
				objects.set(key, {
					body: value instanceof Uint8Array ? value : new Uint8Array(),
					customMetadata: options?.customMetadata,
				});
			},
			async delete(key: string) {
				objects.delete(key);
			},
		};
		const store = createR2AssetStore(bucket);
		await store.put("assets/x/r1/f.zip", new Uint8Array([9]), {
			sizeBytes: 1,
			sha256: "d".repeat(64),
		});
		const got = await store.get("assets/x/r1/f.zip");
		expect(got?.sha256).toBe("d".repeat(64));
		expect(got?.body).toEqual(new Uint8Array([9]));
		const head = await store.head("assets/x/r1/f.zip");
		expect(head?.sizeBytes).toBe(1);
	});
});
