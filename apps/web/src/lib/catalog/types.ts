/**
 * Public catalog v1 wire types — mirror of
 * `docs/architecture/catalog/schema/*.schema.json`.
 *
 * The contract is owned by the catalog docs, not by this file. Parsers in
 * `./parse.ts` validate the fields the UI depends on; unknown fields are
 * ignored per the v1 forward-compatibility rule.
 */

export type CatalogEntryType = "preset" | "script" | "plugin" | "footage";

export interface CatalogAuthor {
	name: string;
	url?: string;
}

export interface CatalogLicense {
	/** SPDX identifier or a terms URL slug — display verbatim. */
	id: string;
	name?: string;
	url?: string;
}

export interface CatalogFile {
	name: string;
	size: number;
	sha256: string;
}

export interface CatalogCompatibility {
	minAppVersion?: string;
	maxAppVersion?: string;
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
	files: CatalogFile[];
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

export interface CatalogErrorEnvelope {
	error: {
		code: CatalogErrorCode;
		message: string;
	};
}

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
