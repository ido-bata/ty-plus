import type { PackageRepo } from "../contract/ports";
import type {
	CatalogCompatibility,
	ConsentRecord,
	DisputeRecord,
	ExternalListing,
	PackageRecord,
	PackageSourceKind,
	PackageStatus,
	ReportRecord,
	TyPlusManifest,
} from "../contract/types";
import type { WorkLinkRecord } from "../contract/work-links";
import type { SqlBatchOperation, SqlExecutor, SqlValue } from "./sql";

/**
 * SQL-backed {@link PackageRepository} plus the publisher-side queries the
 * port does not cover (moderation listing, GitHub source lookup, revision
 * allocation). Runs identically on Cloudflare D1 (via `d1Executor`) and on
 * `node:sqlite` in tests — the schema lives in
 * `services/publisher/migrations/0002_dynamic_catalog.sql` plus the
 * concurrency hardening of `0003_publish_concurrency.sql` (`state_version`,
 * `content_sequences`, `package_assets`).
 */

/**
 * Storage sentinel for "the upstream work version is unknown"
 * (Issue #1208). `packages.version` is NOT NULL and shared with the
 * archive path, so listings record unknown versions under this marker;
 * it is never a SemVer, never reaches the wire (`toPackageRecord`
 * omits it), and never satisfies a SemVer comparison.
 */
export const UNKNOWN_WORK_VERSION = "unknown";

/** Package record plus the server-side columns the wire type omits. */
export interface PackageRow extends PackageRecord {
	/**
	 * Stored work version — a SemVer, or {@link UNKNOWN_WORK_VERSION}
	 * when an external listing's upstream version is unknown.
	 */
	version: string;
	/** Parsed `ty-plus.manifest.json` captured at archive ingest. */
	manifest?: TyPlusManifest;
	/** R2 object key of the immutable published archive. */
	assetKey?: string;
	assetFileName?: string;
	/** Monotonic publish revision allocated at publish time. */
	revision?: number;
	/** Version live at the last successful publish (SemVer baseline). */
	publishedVersion?: string;
	/** Display name derived from the publishing principal's GitHub handle. */
	authorName?: string;
	/**
	 * Optimistic-concurrency counter (migration 0003). Bumped by every
	 * state write; commit paths guard their conditional UPDATE on the
	 * value read at request start.
	 */
	stateVersion?: number;
	/**
	 * Full listing payload (migration 0005): the package fields the
	 * `packages` columns do not cover plus the `ExternalListing` body.
	 * Present only on external-listing rows; `canonicalUrl` mirrors
	 * `payload.listing.canonicalUrl` for the dedupe index.
	 */
	listingPayload?: ListingPayload;
	canonicalUrl?: string;
	/** Operator hold reason (migration 0005); set only when `held`. */
	holdReason?: string;
}

/**
 * Server-side listing payload stored in `packages.listing_json`
 * (migration 0005). Carries the catalog-facing package fields that have
 * no dedicated column plus the {@link ExternalListing} body.
 */
export interface ListingPayload {
	description: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
	listing: ExternalListing;
}

interface PackageDbRow {
	package_id: string;
	content_id: string;
	creator_id: string;
	version: string;
	status: PackageStatus;
	title: string;
	type: PackageRecord["type"];
	manifest_json: string | null;
	archive_sha256: string | null;
	archive_size_bytes: number | null;
	asset_key: string | null;
	asset_file_name: string | null;
	source_kind: PackageSourceKind | null;
	source_repo: string | null;
	source_tag: string | null;
	revision: number | null;
	published_version: string | null;
	author_name: string | null;
	published_at: string | null;
	created_at: string;
	updated_at: string;
	state_version: number;
	listing_json: string | null;
	canonical_url: string | null;
	held: number;
	hold_reason: string | null;
}

function rowToPackage(row: PackageDbRow): PackageRow {
	const pkg: PackageRow = {
		packageId: row.package_id,
		contentId: row.content_id,
		creatorId: row.creator_id,
		version: row.version,
		status: row.status,
		title: row.title,
		type: row.type,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
	if (row.archive_sha256 !== null && row.archive_size_bytes !== null) {
		pkg.archive = {
			sha256: row.archive_sha256,
			sizeBytes: row.archive_size_bytes,
		};
	}
	if (row.source_kind !== null) {
		pkg.source = {
			kind: row.source_kind,
			...(row.source_repo !== null ? { repo: row.source_repo } : {}),
			...(row.source_tag !== null ? { tag: row.source_tag } : {}),
		};
	}
	if (row.published_at !== null) {
		pkg.publishedAt = row.published_at;
	}
	if (row.manifest_json !== null) {
		try {
			pkg.manifest = JSON.parse(row.manifest_json) as TyPlusManifest;
		} catch {
			// A corrupt manifest column must not break record reads; publish
			// re-validates before use and treats absence as "no archive".
			pkg.manifest = undefined;
		}
	}
	if (row.asset_key !== null) {
		pkg.assetKey = row.asset_key;
	}
	if (row.asset_file_name !== null) {
		pkg.assetFileName = row.asset_file_name;
	}
	if (row.revision !== null) {
		pkg.revision = row.revision;
	}
	if (row.published_version !== null) {
		pkg.publishedVersion = row.published_version;
	}
	if (row.author_name !== null) {
		pkg.authorName = row.author_name;
	}
	pkg.stateVersion = row.state_version;
	if (row.listing_json !== null) {
		try {
			pkg.listingPayload = JSON.parse(row.listing_json) as ListingPayload;
			pkg.listing = pkg.listingPayload.listing;
		} catch {
			// A corrupt listing column must not break record reads; the
			// publish path treats absence as "not a listing".
			pkg.listingPayload = undefined;
		}
	}
	if (row.canonical_url !== null) {
		pkg.canonicalUrl = row.canonical_url;
	}
	pkg.held = row.held !== 0;
	if (row.hold_reason !== null) {
		pkg.holdReason = row.hold_reason;
	}
	return pkg;
}

/** Strip server-side columns so port reads return the wire PackageRecord. */
export function toPackageRecord(pkg: PackageRow): PackageRecord {
	const record: PackageRecord = {
		packageId: pkg.packageId,
		contentId: pkg.contentId,
		creatorId: pkg.creatorId,
		// Unknown upstream versions stay absent on the wire — the sentinel
		// is storage-only and must not surface as a work version.
		...(pkg.version !== UNKNOWN_WORK_VERSION ? { version: pkg.version } : {}),
		status: pkg.status,
		title: pkg.title,
		type: pkg.type,
		createdAt: pkg.createdAt,
		updatedAt: pkg.updatedAt,
	};
	if (pkg.archive) {
		record.archive = pkg.archive;
	}
	if (pkg.source) {
		record.source = pkg.source;
	}
	if (pkg.publishedAt) {
		record.publishedAt = pkg.publishedAt;
	}
	if (pkg.listingPayload) {
		const { listing, description, category, tags, platforms, compatibility } =
			pkg.listingPayload;
		record.listing = listing;
		record.listingMeta = {
			description,
			...(category !== undefined ? { category } : {}),
			...(tags !== undefined ? { tags } : {}),
			platforms,
			...(compatibility !== undefined ? { compatibility } : {}),
		};
	} else if (pkg.listing) {
		record.listing = pkg.listing;
		if (pkg.listingMeta) record.listingMeta = pkg.listingMeta;
	}
	if (pkg.held) {
		record.held = true;
	}
	if (pkg.revision !== undefined) {
		record.revision = pkg.revision;
	}
	return record;
}

function packageToValues(pkg: PackageRow): SqlValue[] {
	return [
		pkg.packageId,
		pkg.contentId,
		pkg.creatorId,
		pkg.version,
		pkg.status,
		pkg.title,
		pkg.type,
		pkg.manifest ? JSON.stringify(pkg.manifest) : null,
		pkg.archive?.sha256 ?? null,
		pkg.archive?.sizeBytes ?? null,
		pkg.assetKey ?? null,
		pkg.assetFileName ?? null,
		pkg.source?.kind ?? null,
		pkg.source?.repo ?? null,
		pkg.source?.tag ?? null,
		pkg.revision ?? null,
		pkg.publishedVersion ?? null,
		pkg.authorName ?? null,
		pkg.publishedAt ?? null,
		pkg.createdAt,
		pkg.updatedAt,
		pkg.stateVersion ?? 0,
		pkg.listingPayload ? JSON.stringify(pkg.listingPayload) : null,
		pkg.canonicalUrl ?? pkg.listingPayload?.listing.canonicalUrl ?? null,
		pkg.held ? 1 : 0,
		pkg.holdReason ?? null,
	];
}

/** Bind values for {@link GUARDED_SAVE_SQL} (SET columns, then WHERE). */
function packageSaveValues(
	record: PackageRow,
	expectedStateVersion: number,
): SqlValue[] {
	return [
		record.contentId,
		record.creatorId,
		record.version,
		record.status,
		record.title,
		record.type,
		record.manifest ? JSON.stringify(record.manifest) : null,
		record.archive?.sha256 ?? null,
		record.archive?.sizeBytes ?? null,
		record.assetKey ?? null,
		record.assetFileName ?? null,
		record.source?.kind ?? null,
		record.source?.repo ?? null,
		record.source?.tag ?? null,
		record.revision ?? null,
		record.publishedVersion ?? null,
		record.authorName ?? null,
		record.publishedAt ?? null,
		record.updatedAt,
		record.listingPayload ? JSON.stringify(record.listingPayload) : null,
		record.canonicalUrl ?? record.listingPayload?.listing.canonicalUrl ?? null,
		record.held ? 1 : 0,
		record.holdReason ?? null,
		record.packageId,
		expectedStateVersion,
	];
}

const PACKAGE_COLUMNS = `package_id, content_id, creator_id, version, status,
	title, type, manifest_json, archive_sha256, archive_size_bytes,
	asset_key, asset_file_name, source_kind, source_repo, source_tag,
	revision, published_version, author_name, published_at, created_at, updated_at,
	state_version, listing_json, canonical_url, held, hold_reason`;

const UPSERT_PACKAGE_SQL = `INSERT INTO packages (
	package_id, content_id, creator_id, version, status, title, type,
	manifest_json, archive_sha256, archive_size_bytes, asset_key,
	asset_file_name, source_kind, source_repo, source_tag, revision,
	published_version, author_name, published_at, created_at, updated_at,
	state_version, listing_json, canonical_url, held, hold_reason
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (package_id) DO UPDATE SET
	content_id = excluded.content_id,
	creator_id = excluded.creator_id,
	version = excluded.version,
	status = excluded.status,
	title = excluded.title,
	type = excluded.type,
	manifest_json = excluded.manifest_json,
	archive_sha256 = excluded.archive_sha256,
	archive_size_bytes = excluded.archive_size_bytes,
	asset_key = excluded.asset_key,
	asset_file_name = excluded.asset_file_name,
	source_kind = excluded.source_kind,
	source_repo = excluded.source_repo,
	source_tag = excluded.source_tag,
	revision = excluded.revision,
	published_version = excluded.published_version,
	author_name = excluded.author_name,
	published_at = excluded.published_at,
	updated_at = excluded.updated_at,
	state_version = packages.state_version + 1,
	listing_json = excluded.listing_json,
	canonical_url = excluded.canonical_url,
	held = excluded.held,
	hold_reason = excluded.hold_reason`;

/**
 * Conditional full-row update guarded on the `state_version` read at
 * request start (migration 0003). Immutable columns (`package_id`,
 * `created_at`) are not rewritten. Returns `false` when the stored row
 * moved since the snapshot — the caller must re-read and retry instead
 * of overwriting a concurrent transition (publish / revoke / ingest).
 */
const GUARDED_SAVE_SQL = `UPDATE packages SET
	content_id = ?, creator_id = ?, version = ?, status = ?, title = ?, type = ?,
	manifest_json = ?, archive_sha256 = ?, archive_size_bytes = ?,
	asset_key = ?, asset_file_name = ?, source_kind = ?, source_repo = ?,
	source_tag = ?, revision = ?, published_version = ?, author_name = ?,
	published_at = ?, updated_at = ?, state_version = state_version + 1,
	listing_json = ?, canonical_url = ?, held = ?, hold_reason = ?
WHERE package_id = ? AND state_version = ?`;

/**
 * Atomically claim the next publish revision for a contentId. The seed
 * INSERT lazily initializes the per-contentId counter from committed
 * history (covers rows written before migration 0003 or outside the
 * publish path); the UPDATE then allocates `max(sequence, history) + 1`
 * in a single statement, so concurrent allocators always receive
 * distinct revisions — published asset keys can never collide.
 */
const SEED_REVISION_SEQUENCE_SQL = `INSERT OR IGNORE INTO content_sequences
	(content_id, last_revision)
	SELECT ?, COALESCE(MAX(revision), 0) FROM packages WHERE content_id = ?`;

const ALLOCATE_REVISION_SQL = `UPDATE content_sequences SET last_revision = (
		SELECT MAX(v) FROM (
			SELECT last_revision AS v FROM content_sequences WHERE content_id = ?
			UNION ALL
			SELECT COALESCE(MAX(revision), 0) FROM packages WHERE content_id = ?
		)
	) + 1
	WHERE content_id = ?
	RETURNING last_revision`;

/**
 * Terminal transition draft|published -> revoked. Deliberately NOT
 * guarded on `state_version`: revoke is the terminal state and must win
 * over any in-flight publish, whose own guarded commit then fails on
 * the bumped version. Already-revoked rows report `false` so callers
 * can still run the idempotent collection sweep.
 */
const MARK_REVOKED_SQL = `UPDATE packages
	SET status = 'revoked', updated_at = ?, state_version = state_version + 1
	WHERE package_id = ? AND status != 'revoked'`;

const CONSENT_INSERT_COLUMNS = `consent_id, package_id, content_id,
	creator_id, terms_version, terms_body_ref, consented_at, work_version,
	revision, declared_category, license_basis, display_conditions_json,
	version_change_json, created_at`;

const CONSENT_INSERT_SQL = `INSERT INTO consent_records
	(${CONSENT_INSERT_COLUMNS})
	VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/**
 * Consent insert that lands only when the guarded package update it
 * accompanies already committed inside the same batch (Issue #1210).
 * The marker is this commit's freshly allocated `revision` plus the
 * post-update `state_version` — values no other commit can reproduce,
 * so a lost race inserts zero rows instead of an orphaned audit.
 */
const CONSENT_INSERT_IF_COMMITTED_SQL = `INSERT INTO consent_records
	(${CONSENT_INSERT_COLUMNS})
	SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
	WHERE EXISTS (
		SELECT 1 FROM packages
		WHERE package_id = ? AND revision = ? AND state_version = ?
	)`;

/** Bind values for both consent insert shapes (14 columns). */
function consentRecordValues(record: ConsentRecord): SqlValue[] {
	return [
		record.consentId,
		record.packageId,
		record.contentId,
		record.creatorId,
		record.termsVersion,
		record.termsBodyRef,
		record.consentedAt,
		record.workVersion ?? null,
		record.revision ?? null,
		record.declaredCategory ?? null,
		record.licenseBasis ?? null,
		record.displayConditions ? JSON.stringify(record.displayConditions) : null,
		record.versionChange ? JSON.stringify(record.versionChange) : null,
		record.consentedAt,
	];
}

/** Ownership claim for one published-asset object key (migration 0003). */
export interface PackageAssetRegistration {
	packageId: string;
	contentId: string;
	revision: number;
	assetKey: string;
	createdAt: string;
}

export interface PackageListFilter {
	status?: PackageStatus;
	/** When true, excludes operator-held rows (public catalog reads). */
	excludeHeld?: boolean;
	limit: number;
	offset: number;
}

export class SqlPackageRepo implements PackageRepo {
	constructor(private readonly sql: SqlExecutor) {}

	async createPackage(record: PackageRecord): Promise<PackageRecord> {
		await this.sql
			.prepare(UPSERT_PACKAGE_SQL)
			.bind(...packageToValues(record as PackageRow))
			.run();
		return record;
	}

	async getPackage(packageId: string): Promise<PackageRecord | null> {
		const row = await this.sql
			.prepare(`SELECT ${PACKAGE_COLUMNS} FROM packages WHERE package_id = ?`)
			.bind(packageId)
			.first<PackageDbRow>();
		return row ? toPackageRecord(rowToPackage(row)) : null;
	}

	async getPackageRow(packageId: string): Promise<PackageRow | null> {
		const row = await this.sql
			.prepare(`SELECT ${PACKAGE_COLUMNS} FROM packages WHERE package_id = ?`)
			.bind(packageId)
			.first<PackageDbRow>();
		return row ? rowToPackage(row) : null;
	}

	async getPublishedByContentId(
		contentId: string,
	): Promise<PackageRecord | null> {
		const row = await this.getPublishedRowByContentId(contentId);
		return row ? toPackageRecord(row) : null;
	}

	/** Published row including server-side columns (internal use). */
	async getPublishedRowByContentId(
		contentId: string,
	): Promise<PackageRow | null> {
		const row = await this.sql
			.prepare(
				`SELECT ${PACKAGE_COLUMNS} FROM packages
				 WHERE content_id = ? AND status = 'published' LIMIT 1`,
			)
			.bind(contentId)
			.first<PackageDbRow>();
		return row ? rowToPackage(row) : null;
	}

	/**
	 * Any published package with this contentId other than `excludeId`.
	 * Used by the publish path to enforce global contentId uniqueness
	 * (ADR-0009 §4) before allocating a revision.
	 */
	async findOtherPublishedByContentId(
		contentId: string,
		excludePackageId: string,
	): Promise<PackageRow | null> {
		const row = await this.sql
			.prepare(
				`SELECT ${PACKAGE_COLUMNS} FROM packages
				 WHERE content_id = ? AND status = 'published' AND package_id != ?
				 LIMIT 1`,
			)
			.bind(contentId, excludePackageId)
			.first<PackageDbRow>();
		return row ? rowToPackage(row) : null;
	}

	/** Next monotonic revision for a contentId across all history rows. */
	async nextRevision(contentId: string): Promise<number> {
		const row = await this.sql
			.prepare(
				`SELECT COALESCE(MAX(revision), 0) + 1 AS next
				 FROM packages WHERE content_id = ?`,
			)
			.bind(contentId)
			.first<{ next: number }>();
		return row?.next ?? 1;
	}

	/** Packages whose registered GitHub source matches `repo`. */
	async findBySourceRepo(repo: string): Promise<PackageRow[]> {
		const rows = await this.sql
			.prepare(`SELECT ${PACKAGE_COLUMNS} FROM packages WHERE source_repo = ?`)
			.bind(repo)
			.all<PackageDbRow>();
		return rows.map(rowToPackage);
	}

	async listPackages(filter: PackageListFilter): Promise<{
		items: PackageRow[];
		total: number;
	}> {
		const clauses: string[] = [];
		const params: SqlValue[] = [];
		if (filter.status) {
			clauses.push("status = ?");
			params.push(filter.status);
		}
		if (filter.excludeHeld) {
			clauses.push("held = 0");
		}
		const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
		const totalRow = await this.sql
			.prepare(`SELECT COUNT(*) AS n FROM packages ${where}`)
			.bind(...params)
			.first<{ n: number }>();
		const rows = await this.sql
			.prepare(
				`SELECT ${PACKAGE_COLUMNS} FROM packages ${where}
				 ORDER BY created_at DESC, package_id ASC
				 LIMIT ? OFFSET ?`,
			)
			.bind(...params, filter.limit, filter.offset)
			.all<PackageDbRow>();
		return {
			items: rows.map(rowToPackage),
			total: totalRow?.n ?? 0,
		};
	}

	async listByCreator(
		creatorId: string,
		page: { limit: number; offset: number },
	): Promise<{ items: PackageRecord[]; total: number }> {
		const totalRow = await this.sql
			.prepare("SELECT COUNT(*) AS n FROM packages WHERE creator_id = ?")
			.bind(creatorId)
			.first<{ n: number }>();
		const rows = await this.sql
			.prepare(
				`SELECT ${PACKAGE_COLUMNS} FROM packages WHERE creator_id = ?
				 ORDER BY created_at DESC, package_id ASC
				 LIMIT ? OFFSET ?`,
			)
			.bind(creatorId, page.limit, page.offset)
			.all<PackageDbRow>();
		return {
			items: rows.map((row) => toPackageRecord(rowToPackage(row))),
			total: totalRow?.n ?? 0,
		};
	}

	async savePackage(record: PackageRecord): Promise<PackageRecord> {
		await this.sql
			.prepare(UPSERT_PACKAGE_SQL)
			.bind(...packageToValues(record as PackageRow))
			.run();
		return record;
	}

	/**
	 * Conditional commit used by every publisher state transition
	 * (candidate ingest, source registration, publish). `false` means
	 * the row moved since `expectedStateVersion` was read — nothing was
	 * written.
	 */
	async savePackageIfCurrent(
		record: PackageRow,
		expectedStateVersion: number,
	): Promise<boolean> {
		const result = await this.sql
			.prepare(GUARDED_SAVE_SQL)
			.bind(...packageSaveValues(record, expectedStateVersion))
			.run();
		return result.changes > 0;
	}

	/**
	 * Atomic commit for listing-plane transitions that carry a consent
	 * audit (Issue #1210): the guarded package UPDATE and the consent
	 * INSERT land in one `batch`, so a published version can never move
	 * without its `versionChange`/terms record — and a lost race or a
	 * failed audit write leaves neither side. The consent insert is
	 * conditioned on this commit's freshly allocated `revision` plus the
	 * post-update `state_version`, so it lands only when THIS guarded
	 * update won; a concurrent commit makes both sides no-ops.
	 */
	async savePackageWithConsentIfCurrent(
		record: PackageRow,
		expectedStateVersion: number,
		consent: ConsentRecord | null,
	): Promise<boolean> {
		if (!this.sql.batch) {
			throw new Error(
				"savePackageWithConsentIfCurrent requires a batch-capable executor",
			);
		}
		const operations: SqlBatchOperation[] = [
			{
				sql: GUARDED_SAVE_SQL,
				values: packageSaveValues(record, expectedStateVersion),
			},
		];
		if (consent !== null) {
			// Consent only accompanies published commits, which always
			// carry a freshly allocated revision — the audit's commit
			// marker. Without it the conditional insert cannot prove
			// this update won, so refuse rather than risk an orphan.
			if (record.revision === undefined) {
				throw new Error("consent audit requires a committed revision marker");
			}
			operations.push({
				sql: CONSENT_INSERT_IF_COMMITTED_SQL,
				values: [
					...consentRecordValues(consent),
					record.packageId,
					record.revision,
					expectedStateVersion + 1,
				],
			});
		}
		const results = await this.sql.batch(operations);
		const saved = (results[0]?.changes ?? 0) > 0;
		if (!saved) {
			return false;
		}
		if (consent !== null && (results[1]?.changes ?? 0) !== 1) {
			// Unreachable while the conditional insert and the guarded
			// update share one transaction — surface it rather than
			// report a commit whose audit silently did not land.
			throw new Error("consent audit did not commit with the package update");
		}
		return true;
	}

	/** See {@link MARK_REVOKED_SQL}: `true` when this call flipped the row. */
	async markPackageRevoked(
		packageId: string,
		updatedAt: string,
	): Promise<boolean> {
		const result = await this.sql
			.prepare(MARK_REVOKED_SQL)
			.bind(updatedAt, packageId)
			.run();
		return result.changes > 0;
	}

	/** See {@link ALLOCATE_REVISION_SQL}: atomic per-contentId revision. */
	async allocateRevision(contentId: string): Promise<number> {
		await this.sql
			.prepare(SEED_REVISION_SEQUENCE_SQL)
			.bind(contentId, contentId)
			.run();
		const row = await this.sql
			.prepare(ALLOCATE_REVISION_SQL)
			.bind(contentId, contentId, contentId)
			.first<{ last_revision: number }>();
		return row?.last_revision ?? 1;
	}

	/**
	 * Claim ownership of a published-asset object key for `packageId`
	 * before the object is written. The `asset_key` PRIMARY KEY makes a
	 * revision/key collision between concurrent operations fail here —
	 * before any bytes move — instead of silently overwriting.
	 */
	async registerPackageAsset(
		registration: PackageAssetRegistration,
	): Promise<void> {
		await this.sql
			.prepare(
				`INSERT INTO package_assets
				 (asset_key, package_id, content_id, revision, created_at)
				 VALUES (?, ?, ?, ?, ?)`,
			)
			.bind(
				registration.assetKey,
				registration.packageId,
				registration.contentId,
				registration.revision,
				registration.createdAt,
			)
			.run();
	}

	/** Asset keys this package provably owns (committed + in-flight). */
	async listPackageAssetKeys(packageId: string): Promise<string[]> {
		const rows = await this.sql
			.prepare(`SELECT asset_key FROM package_assets WHERE package_id = ?`)
			.bind(packageId)
			.all<{ asset_key: string }>();
		return rows.map((row) => row.asset_key);
	}

	/**
	 * Release an asset-key claim after its object is gone. Called only
	 * once the object delete succeeded; a surviving row is the durable
	 * retry record for the revoke sweep.
	 */
	async deletePackageAsset(packageId: string, assetKey: string): Promise<void> {
		await this.sql
			.prepare(
				`DELETE FROM package_assets WHERE package_id = ? AND asset_key = ?`,
			)
			.bind(packageId, assetKey)
			.run();
	}

	async createReport(record: ReportRecord): Promise<ReportRecord> {
		await this.sql
			.prepare(
				`INSERT INTO reports
				 (report_id, content_id, reporter_id, reason, detail, status, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				record.reportId,
				record.contentId,
				record.reporterId,
				record.reason,
				record.detail ?? null,
				record.status,
				record.createdAt,
			)
			.run();
		return record;
	}

	async listReports(page: {
		limit: number;
		offset: number;
		status?: ReportRecord["status"];
	}): Promise<{ items: ReportRecord[]; total: number }> {
		const where = page.status ? "WHERE status = ?" : "";
		const params: SqlValue[] = page.status ? [page.status] : [];
		const totalRow = await this.sql
			.prepare(`SELECT COUNT(*) AS n FROM reports ${where}`)
			.bind(...params)
			.first<{ n: number }>();
		const rows = await this.sql
			.prepare(
				`SELECT report_id, content_id, reporter_id, reason, detail,
					status, created_at
				 FROM reports ${where}
				 ORDER BY created_at DESC, report_id ASC
				 LIMIT ? OFFSET ?`,
			)
			.bind(...params, page.limit, page.offset)
			.all<{
				report_id: string;
				content_id: string;
				reporter_id: string;
				reason: ReportRecord["reason"];
				detail: string | null;
				status: ReportRecord["status"];
				created_at: string;
			}>();
		return {
			items: rows.map((row) => ({
				reportId: row.report_id,
				contentId: row.content_id,
				reporterId: row.reporter_id,
				reason: row.reason,
				...(row.detail !== null ? { detail: row.detail } : {}),
				status: row.status,
				createdAt: row.created_at,
			})),
			total: totalRow?.n ?? 0,
		};
	}

	async saveReport(record: ReportRecord): Promise<ReportRecord> {
		await this.sql
			.prepare(`UPDATE reports SET status = ? WHERE report_id = ?`)
			.bind(record.status, record.reportId)
			.run();
		return record;
	}

	/* ---------------------------------------------------------------- */
	/* External listings, consent records, disputes (migration 0005)     */
	/* ---------------------------------------------------------------- */

	/**
	 * Every package row whose listing canonical URL matches the
	 * normalized dedupe key — drafts included so the lookup endpoint can
	 * report `manageable` for the caller's own in-flight drafts.
	 */
	async findByCanonicalUrl(canonicalUrl: string): Promise<PackageRow[]> {
		const rows = await this.sql
			.prepare(
				`SELECT ${PACKAGE_COLUMNS} FROM packages WHERE canonical_url = ?
				 ORDER BY created_at ASC, package_id ASC`,
			)
			.bind(canonicalUrl)
			.all<PackageDbRow>();
		return rows.map(rowToPackage);
	}

	async createConsentRecord(record: ConsentRecord): Promise<ConsentRecord> {
		await this.sql
			.prepare(CONSENT_INSERT_SQL)
			.bind(...consentRecordValues(record))
			.run();
		return record;
	}

	async listConsentRecords(packageId: string): Promise<ConsentRecord[]> {
		const rows = await this.sql
			.prepare(
				`SELECT consent_id, package_id, content_id, creator_id,
					terms_version, terms_body_ref, consented_at, work_version,
					revision, declared_category, license_basis,
					display_conditions_json, version_change_json
				 FROM consent_records WHERE package_id = ?
				 ORDER BY consented_at ASC, consent_id ASC`,
			)
			.bind(packageId)
			.all<{
				consent_id: string;
				package_id: string;
				content_id: string;
				creator_id: string;
				terms_version: string;
				terms_body_ref: string;
				consented_at: string;
				work_version: string | null;
				revision: number | null;
				declared_category: string | null;
				license_basis: string | null;
				display_conditions_json: string | null;
				version_change_json: string | null;
			}>();
		return rows.map((row) => ({
			consentId: row.consent_id,
			packageId: row.package_id,
			contentId: row.content_id,
			creatorId: row.creator_id,
			termsVersion: row.terms_version,
			termsBodyRef: row.terms_body_ref,
			consentedAt: row.consented_at,
			...(row.work_version !== null ? { workVersion: row.work_version } : {}),
			...(row.revision !== null ? { revision: row.revision } : {}),
			...(row.declared_category !== null
				? { declaredCategory: row.declared_category }
				: {}),
			...(row.license_basis !== null
				? { licenseBasis: row.license_basis }
				: {}),
			...(row.display_conditions_json !== null
				? {
						displayConditions: JSON.parse(
							row.display_conditions_json,
						) as Record<string, unknown>,
					}
				: {}),
			...(row.version_change_json !== null
				? {
						versionChange: JSON.parse(
							row.version_change_json,
						) as ConsentRecord["versionChange"],
					}
				: {}),
		}));
	}

	async createDispute(record: DisputeRecord): Promise<DisputeRecord> {
		await this.sql
			.prepare(
				`INSERT INTO disputes
				 (dispute_id, receipt_number, kind, content_id, package_id,
				  target_version, target_url, claimant_name, reply_to,
				  evidence, detail, status, created_at, updated_at, ip_hash)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				record.disputeId,
				record.receiptNumber,
				record.kind,
				record.contentId ?? null,
				record.packageId ?? null,
				record.targetVersion ?? null,
				record.targetUrl ?? null,
				record.claimantName ?? null,
				record.replyTo,
				record.evidence ?? null,
				record.detail ?? null,
				record.status,
				record.createdAt,
				record.updatedAt,
				record.ipHash ?? null,
			)
			.run();
		return record;
	}

	/**
	 * Disputes filed from one keyed IP hash since `sinceIso` — the intake
	 * rate limit's counter (migration 0005). Rows without a hash (legacy
	 * or internally-created records) never match.
	 */
	async countDisputesSince(ipHash: string, sinceIso: string): Promise<number> {
		const row = await this.sql
			.prepare(
				`SELECT COUNT(*) AS n FROM disputes
				 WHERE ip_hash = ? AND created_at >= ?`,
			)
			.bind(ipHash, sinceIso)
			.first<{ n: number }>();
		return row?.n ?? 0;
	}

	async getDisputeByReceipt(
		receiptNumber: string,
	): Promise<DisputeRecord | null> {
		const row = await this.sql
			.prepare(
				`SELECT ${DISPUTE_COLUMNS} FROM disputes WHERE receipt_number = ?`,
			)
			.bind(receiptNumber)
			.first<DisputeDbRow>();
		return row ? disputeRowToRecord(row) : null;
	}

	async getDispute(disputeId: string): Promise<DisputeRecord | null> {
		const row = await this.sql
			.prepare(`SELECT ${DISPUTE_COLUMNS} FROM disputes WHERE dispute_id = ?`)
			.bind(disputeId)
			.first<DisputeDbRow>();
		return row ? disputeRowToRecord(row) : null;
	}

	async listDisputes(page: {
		limit: number;
		offset: number;
		status?: DisputeRecord["status"];
	}): Promise<{ items: DisputeRecord[]; total: number }> {
		const where = page.status ? "WHERE status = ?" : "";
		const params: SqlValue[] = page.status ? [page.status] : [];
		const totalRow = await this.sql
			.prepare(`SELECT COUNT(*) AS n FROM disputes ${where}`)
			.bind(...params)
			.first<{ n: number }>();
		const rows = await this.sql
			.prepare(
				`SELECT ${DISPUTE_COLUMNS} FROM disputes ${where}
				 ORDER BY created_at DESC, dispute_id ASC
				 LIMIT ? OFFSET ?`,
			)
			.bind(...params, page.limit, page.offset)
			.all<DisputeDbRow>();
		return {
			items: rows.map(disputeRowToRecord),
			total: totalRow?.n ?? 0,
		};
	}

	async saveDispute(record: DisputeRecord): Promise<DisputeRecord> {
		await this.sql
			.prepare(
				`UPDATE disputes SET status = ?, updated_at = ? WHERE dispute_id = ?`,
			)
			.bind(record.status, record.updatedAt, record.disputeId)
			.run();
		return record;
	}

	/* ---------------------------------------------------------------- */
	/* Work links — author SNS profile + announcements (migration 0006)  */
	/* ---------------------------------------------------------------- */

	/**
	 * Links owned by the given packages, grouped by `packageId`. Used by
	 * the public catalog projection: only the currently published
	 * package's rows can surface, so draft/held/revoked/superseded links
	 * stay invisible by construction.
	 */
	async listWorkLinksByPackageIds(
		packageIds: readonly string[],
	): Promise<Map<string, WorkLinkRecord[]>> {
		const grouped = new Map<string, WorkLinkRecord[]>();
		const rowGroups = await Promise.all(
			chunkIds(packageIds).map((chunk) => {
				const placeholders = chunk.map(() => "?").join(", ");
				return this.sql
					.prepare(
						`SELECT ${WORK_LINK_COLUMNS} FROM work_links
						 WHERE package_id IN (${placeholders})
						 ORDER BY created_at ASC, link_id ASC`,
					)
					.bind(...chunk)
					.all<WorkLinkDbRow>();
			}),
		);
		for (const rows of rowGroups) {
			for (const row of rows) {
				const record = workLinkRowToRecord(row);
				if (!record.packageId) continue;
				const list = grouped.get(record.packageId) ?? [];
				list.push(record);
				grouped.set(record.packageId, list);
			}
		}
		return grouped;
	}

	/** Links owned by one package (management read). */
	async listWorkLinksByPackage(packageId: string): Promise<WorkLinkRecord[]> {
		const rows = await this.sql
			.prepare(
				`SELECT ${WORK_LINK_COLUMNS} FROM work_links
				 WHERE package_id = ?
				 ORDER BY created_at ASC, link_id ASC`,
			)
			.bind(packageId)
			.all<WorkLinkDbRow>();
		return rows.map(workLinkRowToRecord);
	}

	/**
	 * Content-scoped links (`package_id IS NULL`) — the official-works
	 * plane managed through `PUT /publisher/v1/contents/{id}/links`.
	 */
	async listContentWorkLinks(
		contentIds: readonly string[],
	): Promise<Map<string, WorkLinkRecord[]>> {
		const grouped = new Map<string, WorkLinkRecord[]>();
		const rowGroups = await Promise.all(
			chunkIds(contentIds).map((chunk) => {
				const placeholders = chunk.map(() => "?").join(", ");
				return this.sql
					.prepare(
						`SELECT ${WORK_LINK_COLUMNS} FROM work_links
						 WHERE package_id IS NULL AND content_id IN (${placeholders})
						 ORDER BY created_at ASC, link_id ASC`,
					)
					.bind(...chunk)
					.all<WorkLinkDbRow>();
			}),
		);
		for (const rows of rowGroups) {
			for (const row of rows) {
				const record = workLinkRowToRecord(row);
				const list = grouped.get(record.contentId) ?? [];
				list.push(record);
				grouped.set(record.contentId, list);
			}
		}
		return grouped;
	}

	/** Content-scoped links for one contentId (management read). */
	async listWorkLinksByContentId(contentId: string): Promise<WorkLinkRecord[]> {
		const rows = await this.sql
			.prepare(
				`SELECT ${WORK_LINK_COLUMNS} FROM work_links
				 WHERE content_id = ? AND package_id IS NULL
				 ORDER BY created_at ASC, link_id ASC`,
			)
			.bind(contentId)
			.all<WorkLinkDbRow>();
		return rows.map(workLinkRowToRecord);
	}

	/**
	 * Full replacement of a package's link set (the author's edit/remove
	 * path). Delete-then-insert is sequential — there is no cross-statement
	 * transaction on the executor port, and a partial failure leaves a
	 * still-valid subset the next PUT repairs.
	 */
	async replacePackageWorkLinks(
		packageId: string,
		records: readonly WorkLinkRecord[],
	): Promise<WorkLinkRecord[]> {
		await this.sql
			.prepare(`DELETE FROM work_links WHERE package_id = ?`)
			.bind(packageId)
			.run();
		await Promise.all(records.map((record) => this.insertWorkLink(record)));
		return this.listWorkLinksByPackage(packageId);
	}

	/** Full replacement of a content-scoped (official) link set. */
	async replaceContentWorkLinks(
		contentId: string,
		records: readonly WorkLinkRecord[],
	): Promise<WorkLinkRecord[]> {
		await this.sql
			.prepare(
				`DELETE FROM work_links WHERE content_id = ? AND package_id IS NULL`,
			)
			.bind(contentId)
			.run();
		await Promise.all(records.map((record) => this.insertWorkLink(record)));
		return this.listWorkLinksByContentId(contentId);
	}

	private async insertWorkLink(record: WorkLinkRecord): Promise<void> {
		await this.sql
			.prepare(
				`INSERT INTO work_links
				 (link_id, content_id, package_id, creator_id, kind, provider,
				  url, account, work_version, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				record.linkId,
				record.contentId,
				record.packageId ?? null,
				record.creatorId,
				record.kind,
				record.provider,
				record.url,
				record.account,
				record.version ?? null,
				record.createdAt,
				record.updatedAt,
			)
			.run();
	}
}

const DISPUTE_COLUMNS = `dispute_id, receipt_number, kind, content_id,
	package_id, target_version, target_url, claimant_name, reply_to,
	evidence, detail, status, created_at, updated_at, ip_hash`;

interface DisputeDbRow {
	dispute_id: string;
	receipt_number: string;
	kind: DisputeRecord["kind"];
	content_id: string | null;
	package_id: string | null;
	target_version: string | null;
	target_url: string | null;
	claimant_name: string | null;
	reply_to: string;
	evidence: string | null;
	detail: string | null;
	status: DisputeRecord["status"];
	created_at: string;
	updated_at: string;
	ip_hash: string | null;
}

function disputeRowToRecord(row: DisputeDbRow): DisputeRecord {
	return {
		disputeId: row.dispute_id,
		receiptNumber: row.receipt_number,
		kind: row.kind,
		...(row.content_id !== null ? { contentId: row.content_id } : {}),
		...(row.package_id !== null ? { packageId: row.package_id } : {}),
		...(row.target_version !== null
			? { targetVersion: row.target_version }
			: {}),
		...(row.target_url !== null ? { targetUrl: row.target_url } : {}),
		...(row.claimant_name !== null ? { claimantName: row.claimant_name } : {}),
		replyTo: row.reply_to,
		...(row.evidence !== null ? { evidence: row.evidence } : {}),
		...(row.detail !== null ? { detail: row.detail } : {}),
		status: row.status,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
		...(row.ip_hash !== null ? { ipHash: row.ip_hash } : {}),
	};
}

/* ------------------------------------------------------------------ */
/* Work links (migration 0006, Issue #1190)                            */
/* ------------------------------------------------------------------ */

const WORK_LINK_COLUMNS = `link_id, content_id, package_id, creator_id,
	kind, provider, url, account, work_version, created_at, updated_at`;

interface WorkLinkDbRow {
	link_id: string;
	content_id: string;
	package_id: string | null;
	creator_id: string;
	kind: WorkLinkRecord["kind"];
	provider: WorkLinkRecord["provider"];
	url: string;
	account: string;
	work_version: string | null;
	created_at: string;
	updated_at: string;
}

function workLinkRowToRecord(row: WorkLinkDbRow): WorkLinkRecord {
	return {
		linkId: row.link_id,
		contentId: row.content_id,
		...(row.package_id !== null ? { packageId: row.package_id } : {}),
		creatorId: row.creator_id,
		kind: row.kind,
		provider: row.provider,
		url: row.url,
		account: row.account,
		...(row.work_version !== null ? { version: row.work_version } : {}),
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

/** Chunk id lists so IN(...) stays under SQLite/D1 variable limits. */
function chunkIds(ids: readonly string[], size = 500): string[][] {
	const chunks: string[][] = [];
	for (let i = 0; i < ids.length; i += size) {
		chunks.push(ids.slice(i, i + size));
	}
	return chunks;
}
