import type { CatalogEntry, PackageRecord, ReportRecord } from "./types";

/**
 * Storage ports for the catalog service family (ADR-0008 / ADR-0009).
 *
 * These interfaces are the swappable boundary between the wire contracts
 * and persistence. Two implementation families are foreseen:
 *
 * - Static (ADR-0008): official, Git-managed content served from the
 *   published manifest + Cloudflare Static Assets (`ASSETS` binding).
 *   Read-only; writes happen through Git commits and deploys.
 * - Dynamic (ADR-0009): community packages persisted in D1 (records) and
 *   R2 or GitHub Releases (archive bytes). Selected per deployment; the
 *   `/catalog/v1` read contract is identical either way.
 *
 * Implementations must preserve the public-visibility rule: draft,
 * revoked, and not-yet-published revisions are never returned by
 * `CatalogRepository` reads (see `docs/architecture/catalog/index.md`).
 */

/** Query shape mirroring `GET /catalog/v1/contents` parameters. */
export interface CatalogSearchQuery {
	q?: string;
	category?: string;
	tag?: string;
	platform?: string;
	limit: number;
	offset: number;
}

export interface CatalogSearchResult {
	items: CatalogEntry[];
	total: number;
}

/**
 * Read-side repository for published catalog entries. Implementations:
 * manifest-backed static store (official content) and D1-backed dynamic
 * store (community packages). A composite may merge both so that
 * `/catalog/v1` serves one unified result set.
 */
export interface CatalogRepository {
	/** Returns the published entry or `null` for unknown/draft/revoked ids. */
	getEntry(contentId: string): Promise<CatalogEntry | null>;
	/** Published entries matching the query, ordered per api-contract.md. */
	searchEntries(query: CatalogSearchQuery): Promise<CatalogSearchResult>;
}

export interface AssetObjectMeta {
	/** Storage key, e.g. `assets/<contentId>/r<revision>/<fileName>`. */
	key: string;
	sizeBytes: number;
	/** Lowercase hex sha256 when known; verified before serving bytes. */
	sha256?: string;
}

export interface AssetObject extends AssetObjectMeta {
	body: Uint8Array | ReadableStream<Uint8Array>;
}

/**
 * Read-only asset access. The static ASSETS binding and download URLs of
 * synced GitHub Releases both satisfy this port.
 */
export interface CatalogAssetReader {
	head(key: string): Promise<AssetObjectMeta | null>;
	get(key: string): Promise<AssetObject | null>;
}

/**
 * Mutable asset store for the dynamic plane (R2, or GitHub Releases used
 * as the archive origin). The static implementation intentionally does
 * NOT satisfy this port — official assets change only via Git + deploy.
 */
export interface CatalogAssetStore extends CatalogAssetReader {
	put(
		key: string,
		body: Uint8Array | ReadableStream<Uint8Array>,
		meta: { sizeBytes: number; sha256?: string },
	): Promise<AssetObjectMeta>;
	delete(key: string): Promise<void>;
}

/**
 * Persistence for publisher-side records (packages and moderation
 * reports). D1 is the reference implementation; the port exists so tests
 * and alternate deployments can substitute in-memory stores.
 */
export interface PackageRepository {
	createPackage(record: PackageRecord): Promise<PackageRecord>;
	getPackage(packageId: string): Promise<PackageRecord | null>;
	/** Published projection lookup by public contentId, if any. */
	getPublishedByContentId(contentId: string): Promise<PackageRecord | null>;
	listByCreator(
		creatorId: string,
		page: { limit: number; offset: number },
	): Promise<{ items: PackageRecord[]; total: number }>;
	savePackage(record: PackageRecord): Promise<PackageRecord>;

	createReport(record: ReportRecord): Promise<ReportRecord>;
	listReports(page: {
		limit: number;
		offset: number;
		status?: ReportRecord["status"];
	}): Promise<{ items: ReportRecord[]; total: number }>;
	saveReport(record: ReportRecord): Promise<ReportRecord>;
}
