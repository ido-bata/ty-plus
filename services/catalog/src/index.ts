/**
 * Public surface of the catalog delivery face. The publish pipeline
 * (`./publish`) and its CLI are intentionally not re-exported here so that
 * bundling the handler never pulls filesystem code into a Worker.
 */

export type { CatalogAssetSource } from "./handler";
export { createCatalogHandler } from "./handler";
export {
	CATALOG_CONTENT_ID_PATTERN,
	CATALOG_FILE_NAME_PATTERN,
	CATALOG_SHA256_PATTERN,
	type CatalogAuthor,
	type CatalogCompatibility,
	type CatalogContentType,
	type CatalogEntry,
	type CatalogEntryFile,
	type CatalogError,
	type CatalogLicense,
	type CatalogManifest,
	type CatalogSearchResponse,
	type DownloadDescriptor,
} from "./types";
