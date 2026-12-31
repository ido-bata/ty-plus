/**
 * Public catalog v1 wire types — mirror of
 * `docs/architecture/catalog/schemas/*.schema.json`.
 *
 * The contract is owned by the catalog docs, not by this file. Parsers in
 * `./parse.ts` validate the fields the UI depends on; unknown fields are
 * ignored per the v1 forward-compatibility rule.
 */

export type CatalogEntryType = "preset" | "script" | "plugin" | "footage";

interface CatalogAuthor {
	name: string;
	url?: string;
}

interface CatalogLicense {
	/** SPDX identifier or a terms URL slug — display verbatim. */
	id: string;
	name?: string;
	url?: string;
}

interface CatalogFile {
	name: string;
	size: number;
	sha256: string;
}

interface CatalogCompatibility {
	minAppVersion?: string;
	maxAppVersion?: string;
}

type CatalogListingRelation = "author" | "third-party";

/** SNS providers allowlisted for author work links (Issue #1190). */
export type WorkLinkProvider = "x" | "bluesky" | "github";

/**
 * Public projection of one author SNS link. Carries no ids or handles —
 * only the provider and the normalized URL.
 */
export interface CatalogWorkLink {
	provider: WorkLinkProvider;
	url: string;
}

interface CatalogListingTarget {
	label?: string;
	url: string;
	// ast-grep-ignore: typescript-registered-long-form-token -- wire field name (external contract)
	environment?: string;
	installNotes?: string;
}

/**
 * Public projection of an external canonical listing (Issue #1188).
 * Present only on entries that link out to a publisher-operated
 * distribution URL; those entries carry `files: []` and no hosted bytes.
 */
export interface CatalogListing {
	relation: CatalogListingRelation;
	presenterName?: string;
	presenterUrl?: string;
	canonicalUrl: string;
	purpose?: string;
	supportedVersions?: string;
	targets: CatalogListingTarget[];
	licenseScope?: {
		appliesToSource?: boolean;
		appliesToBinary?: boolean;
	};
}

export interface CatalogEntry {
	contentId: string;
	revision: number;
	type: CatalogEntryType;
	title: string;
	description?: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: CatalogCompatibility;
	author: CatalogAuthor;
	license: CatalogLicense;
	/**
	 * Distributed files. Empty for external canonical listings, which
	 * carry `listing` instead and serve no bytes.
	 */
	files: CatalogFile[];
	/** Present only on external-listing entries (Issue #1188). */
	listing?: CatalogListing;
	/**
	 * Author SNS profile link (Issue #1190). Projected only for
	 * author-relation works — never for third-party listings.
	 */
	authorProfile?: CatalogWorkLink;
	/** Author announcement posts, already version/account filtered. */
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

export interface CatalogDownloadDescriptor {
	url: string;
	sha256: string;
	sizeBytes: number;
	fileName: string;
	revision: number;
	expiresAt?: string;
}

/** URL search state for the `/catalog` list route. */
export interface CatalogRouteSearch {
	q?: string;
	category?: string;
	tag?: string;
	platform?: string;
	/** 1-based page number. */
	page?: number;
}

/** Error codes from `docs/architecture/catalog/api-contract.md`. */
export type CatalogErrorCode =
	| "invalid_parameter"
	| "content_not_found"
	| "method_not_allowed"
	| "rate_limited"
	| "internal_error"
	| "service_unavailable";

/**
 * Client-side taxonomy for a failed catalog call. `network_unavailable`
 * covers transport failures (DNS, timeout, TLS) that have no HTTP status,
 * matching the contract's client expectation.
 */
export type CatalogFailure =
	| "invalid_parameter"
	| "content_not_found"
	| "rate_limited"
	| "internal_error"
	| "service_unavailable"
	| "network_unavailable"
	| "malformed_response";
