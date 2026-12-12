/**
 * Wire-level types for the R1 online catalog service (ADR-0008, #982).
 *
 * These types mirror `docs/architecture/catalog/schema/*.json`, which is the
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
