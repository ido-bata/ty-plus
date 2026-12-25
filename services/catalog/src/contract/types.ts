/**
 * Wire-level types for the R1 online catalog service (ADR-0008, #982).
 *
 * These types mirror `docs/architecture/catalog/schemas/*.json`, which is the
 * machine-readable source of truth. Keep both in sync: any field added here
 * must exist in the JSON Schema (and vice versa).
 */

export type CatalogContentType = "preset" | "script" | "plugin" | "footage";

export interface CatalogAuthor {
	name: string;
	url?: string;
}

export interface CatalogLicense {
	id: string;
	name?: string;
	url?: string;
}

export interface CatalogEntryFile {
	name: string;
	size: number;
	sha256: string;
}

export interface CatalogCompatibility {
	minAppVersion?: string;
	maxAppVersion?: string;
}

/**
 * One published catalog content item. This is the published projection only:
 * draft / revoked / future-publish state never reaches the manifest (see
 * `docs/architecture/catalog/index.md` — 公開状態).
 */
export interface CatalogEntry {
	contentId: string;
	revision: number;
	type: CatalogContentType;
	title: string;
	description?: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
	/**
	 * Optional publisher identity (ADR-0009). Present only on
	 * community-published entries; official Git-managed entries omit it.
	 * Backward-compatible optional extension of the v1 read contract.
	 */
	creatorId?: string;
	author: CatalogAuthor;
	license: CatalogLicense;
	files: CatalogEntryFile[];
	publishedAt: string;
}

export interface CatalogSearchResponse {
	items: CatalogEntry[];
	total: number;
	limit: number;
	offset: number;
}

export type CatalogErrorCode =
	| "invalid_parameter"
	| "content_not_found"
	| "method_not_allowed"
	| "rate_limited"
	| "internal_error"
	| "service_unavailable";

export interface CatalogError {
	error: {
		code: CatalogErrorCode;
		message: string;
	};
}

export interface DownloadDescriptor {
	url: string;
	sha256: string;
	sizeBytes: number;
	fileName: string;
	revision: number;
	expiresAt?: string;
}

/**
 * Git-managed published manifest emitted by the publish pipeline
 * (`services/catalog/scripts/publish.ts`). Contains only entries that passed
 * every publish-time validation; revocation is expressed by removing the
 * entry from this file.
 */
export interface CatalogManifest {
	version: 1;
	generatedAt: string;
	entries: CatalogEntry[];
}

/** Constraints mirrored from `catalog-entry.schema.json` / `api-contract.md`. */
export const CATALOG_CONTENT_ID_PATTERN =
	/^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
export const CATALOG_FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const CATALOG_SHA256_PATTERN = /^[0-9a-f]{64}$/;

/* ------------------------------------------------------------------ */
/* Package declaration (ty-plus.manifest.json) — ADR-0009 contract 1  */
/* ------------------------------------------------------------------ */

/** SemVer 2.0 pattern shared by manifest / package-create / package record. */
export const PACKAGE_SEMVER_PATTERN =
	/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

/**
 * Install placement inside the uploaded ZIP. `rootPath` selects the
 * directory whose contents form the install payload; omitted means the ZIP
 * root. The pattern forbids `..`, leading `/`, backslashes and empty
 * segments (each segment must start with an ASCII alphanumeric).
 */
export const PACKAGE_INSTALL_ROOT_PATH_PATTERN =
	/^([A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface TyPlusManifestInstall {
	rootPath?: string;
}

/**
 * `ty-plus.manifest.json` embedded in an uploaded package ZIP. Author is
 * intentionally absent: the publishing service derives `author` from the
 * authenticated CreatorPrincipal at publish time.
 */
export interface TyPlusManifest {
	manifestVersion: 1;
	contentId: string;
	version: string;
	type: CatalogContentType;
	title: string;
	description: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
	license: CatalogLicense;
	install: TyPlusManifestInstall;
}

/* ------------------------------------------------------------------ */
/* Auth (/auth/v1) — ADR-0009 contract 3                               */
/* ------------------------------------------------------------------ */

export type CreatorRole = "creator" | "admin";

/**
 * Login provider that owns a creator account (Issue #1060). An account has
 * exactly one identity provider; automatic cross-provider linking is not
 * supported.
 */
export type CreatorAuthProvider = "github" | "google";

export interface CreatorPrincipal {
	creatorId: string;
	handle: string;
	role: CreatorRole;
	/** Provider that authenticated this account. */
	provider: CreatorAuthProvider;
	/**
	 * Provider-stable subject: the GitHub user id as a decimal string, or
	 * the Google `sub` claim. Never client-supplied.
	 */
	subject: string;
	/**
	 * GitHub user id — present only when `provider === "github"` so the
	 * v0.14.0 wire shape stays readable for existing GitHub-linked accounts.
	 * Google accounts never carry a fabricated value.
	 */
	githubUserId?: number;
}

export interface AuthSessionResponse {
	principal: CreatorPrincipal;
}

export type AuthErrorCode =
	| "invalid_state"
	| "unauthenticated"
	| "forbidden"
	| "rate_limited"
	| "internal_error"
	| "service_unavailable";

export interface AuthError {
	error: {
		code: AuthErrorCode;
		message: string;
	};
}

/* ------------------------------------------------------------------ */
/* Publisher / Moderation (/publisher/v1, /webhooks/github)            */
/* ------------------------------------------------------------------ */

export type PackageStatus = "draft" | "published" | "revoked";

export type PackageSourceKind = "zip-upload" | "github-release";

export interface PackageSource {
	kind: PackageSourceKind;
	repo?: string;
	tag?: string;
}

export interface PackageArchive {
	sha256: string;
	sizeBytes: number;
}

/**
 * Server-side package record. `status` is the publish state machine:
 * draft -> published -> revoked. Revoked is terminal; re-publication
 * requires a new packageId.
 */
export interface PackageRecord {
	packageId: string;
	contentId: string;
	creatorId: string;
	version: string;
	status: PackageStatus;
	title: string;
	type: CatalogContentType;
	archive?: PackageArchive;
	source?: PackageSource;
	publishedAt?: string;
	createdAt: string;
	updatedAt: string;
}

/** Body of POST /publisher/v1/packages — editable subset of the manifest. */
export interface PackageCreateRequest {
	contentId: string;
	version: string;
	type: CatalogContentType;
	title: string;
	description: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
	license: CatalogLicense;
}

export interface PackageListResponse {
	items: PackageRecord[];
	total: number;
	limit: number;
	offset: number;
}

export type ReportReason =
	| "spam"
	| "illegal"
	| "malware"
	| "impersonation"
	| "other";

export type ReportStatus = "open" | "resolved" | "dismissed";

export interface ReportCreateRequest {
	contentId: string;
	reason: ReportReason;
	detail?: string;
}

export interface ReportRecord {
	reportId: string;
	contentId: string;
	reporterId: string;
	reason: ReportReason;
	detail?: string;
	status: ReportStatus;
	createdAt: string;
}

export type PublisherErrorCode =
	| "invalid_parameter"
	| "unauthenticated"
	| "forbidden"
	| "invalid_signature"
	| "conflict"
	| "quota_exceeded"
	| "content_not_found"
	| "invalid_package"
	| "rate_limited"
	| "internal_error"
	| "service_unavailable";

export interface PublisherError {
	error: {
		code: PublisherErrorCode;
		message: string;
	};
}

/** Normalized view of a GitHub `release` webhook used for source sync. */
export interface GitHubReleaseWebhook {
	action: string;
	release: {
		tag_name: string;
		assets: {
			name: string;
			size: number;
			browser_download_url: string;
		}[];
	};
	// Wire boundary: the GitHub webhook JSON key is `repository`; the
	// normalized field is `repo` (parseReleaseWebhook maps it).
	repo: {
		full_name: string;
	};
}
