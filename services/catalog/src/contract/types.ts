import type {
	CatalogWorkLink,
	WorkLinkInput,
	WorkLinkRecord,
} from "./work-links";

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

/* ------------------------------------------------------------------ */
/* External canonical listings (Issue #1188, spec #1182)               */
/*                                                                     */
/* A listing points at a distribution URL the author already operates. */
/* ty-plus never mirrors, proxies, or re-hosts the referenced bytes,    */
/* text, or images — the catalog entry only carries the declared        */
/* metadata and links. `files` stays empty for listing entries; the     */
/* `/download` descriptor and `/assets/*` intentionally 404.            */
/* ------------------------------------------------------------------ */

/**
 * Declared relationship between the listing's publisher and the work.
 * `"author"` means the authenticated subject declares themselves the
 * original author; `"third-party"` is an introduction by someone else.
 * Neither value is a verification claim — the public UI must never
 * present a third-party listing as author-official.
 */
export type ListingRelation = "author" | "third-party";

/** One acquisition target inside a listing (per environment/OS). */
export interface ListingTarget {
	/** Optional short label, e.g. the environment name. */
	label?: string;
	/** Canonical HTTPS distribution URL. */
	url: string;
	/** Free-text environment note (OS, host version, edition). */
	// ast-grep-ignore: typescript-registered-long-form-token -- wire field name (external contract)
	environment?: string;
	/** Free-text install guidance shown next to the link. */
	installNotes?: string;
}

/**
 * License declaration for a listing. `id` is an SPDX identifier or a
 * publisher-chosen slug; `url` is the evidence link (license text or
 * terms page on the original source). `appliesToSource` /
 * `appliesToBinary` record whether the terms cover the source and/or the
 * distributed binaries — unknown scopes stay `undefined`, never implied.
 */
export interface ListingLicense {
	id: string;
	name?: string;
	url?: string;
	appliesToSource?: boolean;
	appliesToBinary?: boolean;
}

/**
 * The full external-listing payload stored on a package and projected
 * into the public catalog entry. `canonicalUrl` is the normalized
 * original-distribution URL; it is the dedupe key across all publishers.
 */
export interface ExternalListing {
	canonicalUrl: string;
	relation: ListingRelation;
	/** Public presenter display name; may be omitted (anonymous listing). */
	presenterName?: string;
	presenterUrl?: string;
	/** Original author as declared by the lister — never the account id. */
	originalAuthor: string;
	authorUrl?: string;
	/** Purpose / use-case text. */
	purpose: string;
	/** Supported host versions / OS, verbatim — never fabricated. */
	supportedVersions?: string;
	targets: ListingTarget[];
	license: ListingLicense;
	tags?: string[];
}

/**
 * Public projection of an external listing on a catalog entry. Carries
 * only what a visitor needs to find the canonical target; the internal
 * subject (`creatorId`) stays on the entry's existing field.
 */
export interface CatalogListing {
	relation: ListingRelation;
	presenterName?: string;
	presenterUrl?: string;
	canonicalUrl: string;
	purpose?: string;
	supportedVersions?: string;
	targets: ListingTarget[];
	licenseScope?: {
		appliesToSource?: boolean;
		appliesToBinary?: boolean;
	};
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
	/**
	 * Distributed files. Empty for external canonical listings (Issue
	 * #1188): those entries carry `listing` instead and intentionally have
	 * no downloadable bytes — `/download` and `/assets/*` answer 404.
	 */
	files: CatalogEntryFile[];
	/** Present only on external-listing entries (no hosted bytes). */
	listing?: CatalogListing;
	/**
	 * Author-attached SNS surface (Issue #1190): the declared author
	 * profile and original announcement posts. Present only when the
	 * publisher registered validated links and the entry's relation is
	 * `author` (or it is a self-published archive entry) — third-party
	 * listings never carry these fields.
	 */
	authorProfile?: CatalogWorkLink;
	announcements?: CatalogWorkLink[];
	thumbnailUrl?: string;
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
 * Editable package metadata of an external listing (Issue #1196). A
 * listing `PUT` is a full replacement, so the record must carry these
 * fields back for clients to round-trip an edit without dropping values
 * the form does not expose (e.g. `compatibility`). Present only together
 * with `listing`; identity fields (`contentId` / `version` / `type` /
 * `title`) already live on the record itself.
 */
export type ListingMeta = Pick<
	ListingPackageFields,
	"description" | "category" | "tags" | "platforms" | "compatibility"
>;

/**
 * Server-side package record. `status` is the publish state machine:
 * draft -> published -> revoked. Revoked is terminal; re-publication
 * requires a new packageId.
 *
 * Packages with `listing` set are external canonical listings (Issue
 * #1188): they carry no archive and project `files: []` + `listing` into
 * the catalog. `held` marks an operator hold — a temporary moderation
 * state that is NOT the terminal `revoked` transition.
 */
export interface PackageRecord {
	packageId: string;
	contentId: string;
	creatorId: string;
	/**
	 * Work version. Absent only on external listings whose upstream
	 * version is unknown — the record never substitutes a placeholder
	 * (Issue #1208).
	 */
	version?: string;
	status: PackageStatus;
	title: string;
	type: CatalogContentType;
	archive?: PackageArchive;
	source?: PackageSource;
	/** External listing payload; absent on archive-sourced packages. */
	listing?: ExternalListing;
	/**
	 * Editable metadata of an external listing (Issue #1196); present
	 * only together with `listing`.
	 */
	listingMeta?: ListingMeta;
	/** Operator hold (temporary, reversible) — distinct from `revoked`. */
	held?: boolean;
	/**
	 * Live catalog revision (Issue #1208). Present once published; the
	 * value a listing edit was based on, echoed back as
	 * `expectedRevision` for optimistic concurrency.
	 */
	revision?: number;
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

/* ------------------------------------------------------------------ */
/* External listings, consent records, disputes (Issue #1188 / #1182)  */
/* ------------------------------------------------------------------ */

/**
 * Version marker of the terms-of-service body a publish consent refers
 * to. Bump when the terms text changes; consent records store this value
 * plus the body reference so the accepted terms are reproducible.
 */
export const TERMS_OF_SERVICE_VERSION = "2026-12-terms-v1";
/** Path of the terms page the consent record references. */
export const TERMS_OF_SERVICE_PATH = "/terms";

/** Package fields shared by archive and listing creation. */
export interface ListingPackageFields {
	contentId: string;
	/**
	 * SemVer of the upstream work. Optional for external listings: when
	 * the original version is unknown it stays unknown — a listing never
	 * fabricates one (Issue #1208). Archive packages always carry one.
	 */
	version?: string;
	type: CatalogContentType;
	title: string;
	description: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
}

/** Body of POST /publisher/v1/listings — creates a draft listing. */
export interface ListingCreateRequest extends ListingPackageFields {
	listing: ExternalListing;
}

/**
 * Body of PUT /publisher/v1/packages/{id}/listing — full replacement of
 * the listing metadata and payload (Issue #1208). Corrections never
 * change the work version: `version`, when present, must equal the
 * recorded one; a different value is rejected and belongs to
 * {@link ListingVersionUpdateRequest}. `expectedRevision` carries the
 * catalog revision the edit was based on and is required once the
 * listing is published.
 */
export interface ListingUpdateRequest extends ListingCreateRequest {
	expectedRevision?: number;
}

/**
 * Body of PUT /publisher/v1/packages/{id}/version — the explicit work
 * version operation for external listings (Issue #1208). `version` is
 * the new SemVer, or `null` to record the version as unknown. A change
 * that is not a strict SemVer increase over the published baseline is a
 * correction and requires `correction.reason`; the reason is kept on the
 * consent record so error fixes stay distinguishable from ordinary
 * version regressions.
 */
export interface ListingVersionUpdateRequest {
	version: string | null;
	expectedRevision?: number;
	correction?: {
		reason: string;
	};
}

/** Body of POST /publisher/v1/listings/lookup — dedupe probe. */
export interface ListingLookupRequest {
	url: string;
}

export interface ListingLookupMatch {
	contentId: string;
	title?: string;
	status: PackageStatus;
	/** True when the caller owns the package (or is admin). */
	manageable: boolean;
	/** Present only when `manageable` — needed to edit the listing. */
	packageId?: string;
}

export interface ListingLookupResponse {
	/** Normalized canonical URL the lookup resolved to. */
	canonicalUrl: string;
	matches: ListingLookupMatch[];
}

/**
 * Consent record written at every publish / revise of a listing (and of
 * archive packages). Reproduces the terms version + body reference,
 * timestamp, internal subject, work version, declared category, license
 * basis and display conditions as they stood at that moment.
 */
export interface ConsentRecord {
	consentId: string;
	packageId: string;
	contentId: string;
	/** Internal subject — the authenticated creatorId, never public. */
	creatorId: string;
	termsVersion: string;
	termsBodyRef: string;
	consentedAt: string;
	workVersion?: string;
	/**
	 * Audit of an explicit work-version change (Issue #1208): the
	 * previous and new versions (`null` = unknown), whether the change
	 * was an ordinary update or an error correction, and the recorded
	 * correction basis. Absent on ordinary publish/revise consents.
	 */
	versionChange?: {
		from: string | null;
		to: string | null;
		kind: "update" | "correction";
		reason?: string;
	};
	/** Internal publish revision at consent time (0 for drafts). */
	revision?: number;
	/** Declared category: "author" | "third-party" for listings. */
	declaredCategory?: string;
	/** License basis snapshot: id + evidence URL. */
	licenseBasis?: string;
	/** Display conditions snapshot (JSON object, contract-free). */
	displayConditions?: Record<string, unknown>;
}

export type DisputeKind =
	| "correction"
	| "owner-management"
	| "unauthorized-redistribution";

export type DisputeStatus = "received" | "in_review" | "resolved" | "dismissed";

/** Body of POST /publisher/v1/disputes — public, unauthenticated intake. */
export interface DisputeCreateRequest {
	kind: DisputeKind;
	/** Target work when known (carried over from the detail page). */
	contentId?: string;
	/** Target version and URL carried over from the detail page. */
	targetVersion?: string;
	targetUrl?: string;
	claimantName?: string;
	/** Reply channel: email address or HTTPS URL. Required. */
	replyTo: string;
	/** Evidence description or link. */
	evidence?: string;
	detail?: string;
}

export interface DisputeRecord {
	disputeId: string;
	/** Human-readable receipt number returned to the claimant. */
	receiptNumber: string;
	kind: DisputeKind;
	contentId?: string;
	packageId?: string;
	targetVersion?: string;
	targetUrl?: string;
	claimantName?: string;
	replyTo: string;
	evidence?: string;
	detail?: string;
	status: DisputeStatus;
	createdAt: string;
	updatedAt: string;
	/**
	 * Keyed hash of the claimant's client IP, used only for the intake
	 * rate limit. Internal moderation data — never projected into the
	 * public receipt or any unauthenticated response.
	 */
	ipHash?: string;
}

/** Public receipt lookup response — deliberately minimal. */
export interface DisputeReceipt {
	receiptNumber: string;
	kind: DisputeKind;
	status: DisputeStatus;
	createdAt: string;
}

/** Body of POST /publisher/v1/moderation/packages/{id}/hold. */
export interface PackageHoldRequest {
	reason: string;
}

/** Body of POST /publisher/v1/moderation/disputes/{id}/status. */
export interface DisputeStatusRequest {
	status: DisputeStatus;
}

/**
 * Body of PUT /publisher/v1/packages/{id}/links and
 * PUT /publisher/v1/contents/{contentId}/links (Issue #1190). Full
 * replacement of the work's SNS link set; an empty array removes every
 * link (the author's removal path).
 */
export interface WorkLinksUpdateRequest {
	links: WorkLinkInput[];
}

/** Response of the work-links GET/PUT endpoints. */
export interface WorkLinksResponse {
	items: WorkLinkRecord[];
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
