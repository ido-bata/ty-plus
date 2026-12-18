import type { PackageRepository } from "../ports";
import type {
	PackageRecord,
	PackageSourceKind,
	PackageStatus,
	ReportRecord,
	TyPlusManifest,
} from "../types";
import type { SqlExecutor, SqlValue } from "./sql";

/**
 * SQL-backed {@link PackageRepository} plus the publisher-side queries the
 * port does not cover (moderation listing, GitHub source lookup, revision
 * allocation). Runs identically on Cloudflare D1 (via `d1Executor`) and on
 * `node:sqlite` in tests — the schema lives in
 * `services/catalog/migrations/0001_dynamic_catalog.sql`.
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
	];
}

const PACKAGE_COLUMNS = `package_id, content_id, creator_id, version, status,
	title, type, manifest_json, archive_sha256, archive_size_bytes,
	asset_key, asset_file_name, source_kind, source_repo, source_tag,
	revision, published_version, author_name, published_at, created_at, updated_at`;

const UPSERT_PACKAGE_SQL = `INSERT INTO packages (
	package_id, content_id, creator_id, version, status, title, type,
	manifest_json, archive_sha256, archive_size_bytes, asset_key,
	asset_file_name, source_kind, source_repo, source_tag, revision,
	published_version, author_name, published_at, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
	updated_at = excluded.updated_at`;

export interface PackageListFilter {
	status?: PackageStatus;
	limit: number;
	offset: number;
}

export class SqlPackageRepository implements PackageRepository {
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
