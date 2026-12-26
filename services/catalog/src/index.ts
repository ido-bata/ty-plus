/**
 * Public surface of the catalog delivery face. The publish pipeline
 * (`./publish`) and its CLI are intentionally not re-exported here so that
 * bundling the handler never pulls filesystem code into a Worker.
 */

export type {
	AssetObject,
	AssetObjectMeta,
	CatalogAssetReader,
	CatalogAssetStore,
	CatalogRepo,
	CatalogSearchQuery,
	CatalogSearchResult,
	PackageRepo,
} from "./contract/ports";
export {
	type AuthError,
	type AuthErrorCode,
	type AuthSessionResponse,
	CATALOG_CONTENT_ID_PATTERN,
	CATALOG_FILE_NAME_PATTERN,
	CATALOG_SHA256_PATTERN,
	type CatalogAuthor,
	type CatalogCompatibility,
	type CatalogContentType,
	type CatalogEntry,
	type CatalogEntryFile,
	type CatalogError,
	type CatalogErrorCode,
	type CatalogLicense,
	type CatalogManifest,
	type CatalogSearchResponse,
	type CreatorAuthProvider,
	type CreatorPrincipal,
	type CreatorRole,
	type DownloadDescriptor,
	type GitHubReleaseWebhook,
	PACKAGE_INSTALL_ROOT_PATH_PATTERN,
	PACKAGE_SEMVER_PATTERN,
	type PackageArchive,
	type PackageCreateRequest,
	type PackageListResponse,
	type PackageRecord,
	type PackageSource,
	type PackageSourceKind,
	type PackageStatus,
	type PublisherError,
	type PublisherErrorCode,
	type ReportCreateRequest,
	type ReportReason,
	type ReportRecord,
	type ReportStatus,
	type TyPlusManifest,
	type TyPlusManifestInstall,
} from "./contract/types";
export type { CatalogAssetSource } from "./handler/router";
export {
	CatalogUnavailableError,
	createCatalogHandler,
} from "./handler/router";
