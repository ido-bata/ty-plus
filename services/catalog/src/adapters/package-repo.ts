import type { PackageRepo } from "../contract/ports";
import type {
	PackageRecord,
	PackageSourceKind,
	PackageStatus,
	ReportRecord,
	TyPlusManifest,
} from "../contract/types";
import type { SqlExecutor, SqlValue } from "./sql";

/**
 * SQL-backed {@link PackageRepository} plus the publisher-side queries the
 * port does not cover (moderation listing, GitHub source lookup, revision
 * allocation). Runs identically on Cloudflare D1 (via `d1Executor`) and on
 * `node:sqlite` in tests — the schema lives in
 * `services/publisher/migrations/0002_dynamic_catalog.sql` plus the
 * concurrency hardening of `0003_publish_concurrency.sql` (`state_version`,
 * `content_sequences`, `package_assets`).
 */

/** Package record plus the server-side columns the wire type omits. */
export interface PackageRow extends PackageRecord {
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
	return pkg;
}

/** Strip server-side columns so port reads return the wire PackageRecord. */
function toWireRecord(pkg: PackageRow): PackageRecord {
	const record: PackageRecord = {
		packageId: pkg.packageId,
		contentId: pkg.contentId,
		creatorId: pkg.creatorId,
		version: pkg.version,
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
	];
}

const PACKAGE_COLUMNS = `package_id, content_id, creator_id, version, status,
	title, type, manifest_json, archive_sha256, archive_size_bytes,
	asset_key, asset_file_name, source_kind, source_repo, source_tag,
	revision, published_version, author_name, published_at, created_at, updated_at,
	state_version`;

const UPSERT_PACKAGE_SQL = `INSERT INTO packages (
	package_id, content_id, creator_id, version, status, title, type,
	manifest_json, archive_sha256, archive_size_bytes, asset_key,
	asset_file_name, source_kind, source_repo, source_tag, revision,
	published_version, author_name, published_at, created_at, updated_at,
	state_version
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
	state_version = packages.state_version + 1`;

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
	published_at = ?, updated_at = ?, state_version = state_version + 1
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
		return row ? toWireRecord(rowToPackage(row)) : null;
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
		return row ? toWireRecord(row) : null;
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
		const where = filter.status ? "WHERE status = ?" : "";
		const params: SqlValue[] = filter.status ? [filter.status] : [];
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
			items: rows.map((row) => toWireRecord(rowToPackage(row))),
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
			.bind(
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
				record.packageId,
				expectedStateVersion,
			)
			.run();
		return result.changes > 0;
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
}
