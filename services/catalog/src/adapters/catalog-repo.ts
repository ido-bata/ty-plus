import type {
	CatalogRepo,
	CatalogSearchQuery,
	CatalogSearchResult,
} from "../contract/ports";
import type {
	CatalogEntry,
	ExternalListing,
	TyPlusManifest,
} from "../contract/types";
import {
	projectPublicWorkLinks,
	type WorkLinkRecord,
} from "../contract/work-links";
import {
	type PackageRow,
	SqlPackageRepo,
	UNKNOWN_WORK_VERSION,
} from "./package-repo";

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
export class SqlCatalogRepo extends SqlPackageRepo implements CatalogRepo {
	/** Every currently published entry (unpaginated), for manifest builds. */
	async listPublishedEntries(): Promise<CatalogEntry[]> {
		const packages = await this.listPublishedPackages();
		const linksByPackage = await this.listWorkLinksByPackageIds(
			packages.map((pkg) => pkg.packageId),
		);
		return packages
			.map((pkg) =>
				packageToEntry(pkg, linksByPackage.get(pkg.packageId) ?? []),
			)
			.filter((entry): entry is CatalogEntry => entry !== null);
	}

	async getEntry(contentId: string): Promise<CatalogEntry | null> {
		const pkg = await this.getPublishedRowByContentId(contentId);
		// Operator-held rows (migration 0005) answer the same 404 as
		// draft/revoked — hold is a moderation state, not a status.
		if (!pkg || pkg.held) {
			return null;
		}
		const links = await this.listWorkLinksByPackage(pkg.packageId);
		return packageToEntry(pkg, links);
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
			// Operator-held rows (migration 0005) stay out of the public
			// catalog until restored — same 404 contract as draft/revoked.
			excludeHeld: true,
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

function packageToEntry(
	pkg: PackageRow,
	links: readonly WorkLinkRecord[] = [],
): CatalogEntry | null {
	if (pkg.status !== "published" || !pkg.publishedAt) {
		return null;
	}
	// External canonical listings (Issue #1188) carry no archive: they
	// project `files: []` plus the public `listing` projection. The
	// manifest path below stays authoritative for archive packages.
	if (pkg.listingPayload) {
		return listingToEntry(pkg, pkg.listingPayload, links);
	}
	const manifest = pkg.manifest as TyPlusManifest | undefined;
	if (
		!manifest ||
		pkg.revision === undefined ||
		!pkg.assetFileName ||
		!pkg.archive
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
	// Archive packages are self-published: links always project under the
	// author relation (Issue #1190).
	Object.assign(
		entry,
		projectPublicWorkLinks(links, {
			authorRelation: true,
			currentVersion: knownWorkVersion(pkg),
		}),
	);
	return entry;
}

/**
 * Project a listing row into a public catalog entry. `files` stays
 * empty — `/download` and `/assets/*` intentionally 404 for listings.
 * Only the public {@link CatalogListing} shape is exposed; the internal
 * presenter identity and license evidence stay server-side.
 */
function listingToEntry(
	pkg: PackageRow,
	payload: NonNullable<PackageRow["listingPayload"]>,
	links: readonly WorkLinkRecord[] = [],
): CatalogEntry | null {
	const listing = payload.listing as ExternalListing | undefined;
	if (!listing || listing.targets.length === 0) {
		return null;
	}
	const entry: CatalogEntry = {
		contentId: pkg.contentId,
		// Listings have no archive revision; reuse the package revision
		// counter so `revision` stays a monotonic publish marker.
		revision: pkg.revision ?? 0,
		type: pkg.type,
		title: pkg.title,
		description: payload.description,
		platforms: payload.platforms,
		creatorId: pkg.creatorId,
		author: {
			name: listing.presenterName ?? listing.originalAuthor,
			...(listing.authorUrl ? { url: listing.authorUrl } : {}),
		},
		license: {
			id: listing.license.id,
			...(listing.license.name ? { name: listing.license.name } : {}),
			...(listing.license.url ? { url: listing.license.url } : {}),
		},
		files: [],
		listing: {
			relation: listing.relation,
			...(listing.presenterName
				? { presenterName: listing.presenterName }
				: {}),
			...(listing.presenterUrl ? { presenterUrl: listing.presenterUrl } : {}),
			canonicalUrl: listing.canonicalUrl,
			...(listing.purpose ? { purpose: listing.purpose } : {}),
			...(listing.supportedVersions
				? { supportedVersions: listing.supportedVersions }
				: {}),
			targets: listing.targets,
			...(listing.license.appliesToSource !== undefined ||
			listing.license.appliesToBinary !== undefined
				? {
						licenseScope: {
							...(listing.license.appliesToSource !== undefined
								? { appliesToSource: listing.license.appliesToSource }
								: {}),
							...(listing.license.appliesToBinary !== undefined
								? { appliesToBinary: listing.license.appliesToBinary }
								: {}),
						},
					}
				: {}),
		},
		publishedAt: pkg.publishedAt ?? "",
	};
	if (payload.category) {
		entry.category = payload.category;
	}
	if (payload.tags && payload.tags.length > 0) {
		entry.tags = payload.tags;
	}
	if (payload.compatibility) {
		entry.compatibility = payload.compatibility;
	}
	// Third-party listings never project author links: an introducer's
	// SNS is not the author's (Issue #1190).
	Object.assign(
		entry,
		projectPublicWorkLinks(links, {
			authorRelation: listing.relation === "author",
			currentVersion: knownWorkVersion(pkg),
		}),
	);
	return entry;
}

/**
 * The SemVer work version announcements gate on, or `undefined` when the
 * version is unknown — version-tagged announcements then stay hidden
 * rather than matching a placeholder (Issue #1208).
 */
function knownWorkVersion(pkg: PackageRow): string | undefined {
	const version = pkg.publishedVersion ?? pkg.version;
	return version !== UNKNOWN_WORK_VERSION ? version : undefined;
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
