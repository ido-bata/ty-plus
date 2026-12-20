import type {
	CatalogRepository,
	CatalogSearchQuery,
	CatalogSearchResult,
} from "../ports";
import type { CatalogEntry, TyPlusManifest } from "../types";
import { type PackageRow, SqlPackageRepository } from "./package-repository";

/**
 * D1-backed {@link CatalogRepository} for the dynamic (community) plane.
 *
 * The public-visibility rule is enforced in SQL: only rows with
 * `status = 'published'` are ever read, so draft / revoked / unknown
 * contentIds collapse to the same `null` (404) as the read contract
 * requires. Entries are projected from the stored `ty-plus.manifest.json`
 * plus the publish-time archive metadata — the same fields a static
 * manifest entry would carry.
 */
export class SqlCatalogRepository
	extends SqlPackageRepository
	implements CatalogRepository
{
	/** Every currently published entry (unpaginated), for manifest builds. */
	async listPublishedEntries(): Promise<CatalogEntry[]> {
		const packages = await this.listPublishedPackages();
		return packages
			.map(packageToEntry)
			.filter((entry): entry is CatalogEntry => entry !== null);
	}

	async getEntry(contentId: string): Promise<CatalogEntry | null> {
		const pkg = await this.getPublishedRowByContentId(contentId);
		if (!pkg) {
			return null;
		}
		return packageToEntry(pkg);
	}

	async searchEntries(query: CatalogSearchQuery): Promise<CatalogSearchResult> {
		const entries = await this.listPublishedEntries();
		const matched = entries
			.filter((entry) => entryMatches(entry, query))
			.sort(compareEntries);
		return {
			items: matched.slice(query.offset, query.offset + query.limit),
			total: matched.length,
		};
	}

	private async listPublishedPackages(): Promise<PackageRow[]> {
		// The per-creator published quota (ADR-0009 未確定事項) bounds this
		// set in practice; the explicit cap only guards a misconfigured
		// deployment from an unbounded scan.
		const page = await this.listPackages({
			status: "published",
			limit: 10_000,
			offset: 0,
		});
		return page.items;
	}
}

/** Deterministic asset file name for a published archive (ADR-0009 §1). */
export function publishedAssetFileName(
	contentId: string,
	revision: number,
): string {
	return `${contentId}-r${revision}.zip`;
}

/** R2 object key matching the public `/assets/{contentId}/r{rev}/{file}` URL. */
export function publishedAssetKey(
	contentId: string,
	revision: number,
	fileName: string,
): string {
	return `assets/${contentId}/r${revision}/${fileName}`;
}

function packageToEntry(pkg: PackageRow): CatalogEntry | null {
	const manifest = pkg.manifest as TyPlusManifest | undefined;
	if (
		pkg.status !== "published" ||
		!manifest ||
		pkg.revision === undefined ||
		!pkg.assetFileName ||
		!pkg.archive ||
		!pkg.publishedAt
	) {
		return null;
	}
	const entry: CatalogEntry = {
		contentId: pkg.contentId,
		revision: pkg.revision,
		type: manifest.type,
		title: manifest.title,
		platforms: manifest.platforms,
		creatorId: pkg.creatorId,
		author: { name: pkg.authorName ?? pkg.creatorId },
		license: manifest.license,
		files: [
			{
				name: pkg.assetFileName,
				size: pkg.archive.sizeBytes,
				sha256: pkg.archive.sha256,
			},
		],
		publishedAt: pkg.publishedAt,
	};
	if (manifest.description) {
		entry.description = manifest.description;
	}
	if (manifest.category) {
		entry.category = manifest.category;
	}
	if (manifest.tags && manifest.tags.length > 0) {
		entry.tags = manifest.tags;
	}
	if (manifest.compatibility) {
		entry.compatibility = manifest.compatibility;
	}
	return entry;
}

export function entryMatches(
	entry: CatalogEntry,
	query: CatalogSearchQuery,
): boolean {
	if (query.category !== undefined && entry.category !== query.category) {
		return false;
	}
	if (query.tag !== undefined && !(entry.tags ?? []).includes(query.tag)) {
		return false;
	}
	if (
		query.platform !== undefined &&
		!entry.platforms.includes(query.platform)
	) {
		return false;
	}
	if (query.q !== undefined) {
		const needle = query.q.toLowerCase();
		const haystack = [
			entry.title,
			entry.description ?? "",
			entry.category ?? "",
			(entry.tags ?? []).join(" "),
		]
			.join(" ")
			.toLowerCase();
		if (!haystack.includes(needle)) {
			return false;
		}
	}
	return true;
}

/** publishedAt desc, contentId asc — the api-contract.md ordering. */
export function compareEntries(a: CatalogEntry, b: CatalogEntry): number {
	if (a.publishedAt !== b.publishedAt) {
		return a.publishedAt < b.publishedAt ? 1 : -1;
	}
	return a.contentId < b.contentId ? -1 : a.contentId > b.contentId ? 1 : 0;
}
