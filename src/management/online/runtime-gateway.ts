import {
	CATALOG_CONTENT_TYPES,
	type CatalogContentType,
	type InstalledPackage,
	type PackageCompatibility,
	type PackageUpdateStatus,
	type PresetSearchItem,
} from "@/management/online/contract";

import {
	type RuntimeMethod,
	type RuntimeRequestDispatcher,
	type RuntimeRequestPort,
	scopeRuntimeRequests,
} from "../ipc/request/method";

declare const onlineRuntimeScopeToken: unique symbol;

/** Opaque scope used by generated online methods and their handwritten mapper. */
export type OnlineRuntimeScope = {
	readonly [onlineRuntimeScopeToken]: never;
};

export type OnlineRuntimeMethod<Request, Response> = RuntimeMethod<
	OnlineRuntimeScope,
	Request,
	Response
>;

/**
 * Runtime request port available to the online gateway implementation.
 *
 * Online operations and DTO mapping belong in this file once the generated
 * wire contract exists. This boundary never exposes a generic fetch primitive.
 */
export type OnlineRuntimeGatewayPort = RuntimeRequestPort<OnlineRuntimeScope>;

export const bindOnlineRuntimeGatewayPort = (
	dispatcher: RuntimeRequestDispatcher,
): OnlineRuntimeGatewayPort =>
	scopeRuntimeRequests<OnlineRuntimeScope>(dispatcher);

// --- Connectivity ---

/** Explicit online/offline state as projected to the UI. */
export type ConnectivityState = "unknown" | "online" | "offline" | "checking";

/** Connectivity status payload. */
export interface ConnectivityStatus {
	/** Current state. */
	readonly state: ConnectivityState;
	/** Human-readable label. */
	readonly label: string;
	/** ISO 8601 timestamp of the last check. */
	readonly checkedAt: string;
	/** Error message when offline. */
	readonly errorMessage?: string;
}

/** Wire DTO for connectivity status (mirrors Rust `ConnectivityStatusDto`). */
export interface ConnectivityStatusDTO {
	readonly state: ConnectivityState;
	readonly label: string;
	readonly checked_at: string;
	readonly error_message?: string;
}

/** Method for checking product connectivity and reporting explicit offline state. */
export const ConnectivityCheckMethod: OnlineRuntimeMethod<
	void,
	ConnectivityStatusDTO
> = {
	name: "online.connectivity.check",
};

/** Map the wire connectivity DTO to the domain shape used by the UI. */
export const mapConnectivityStatus = (
	status: ConnectivityStatusDTO,
): ConnectivityStatus => ({
	state: status.state,
	label: status.label,
	checkedAt: status.checked_at,
	...(status.error_message !== undefined
		? { errorMessage: status.error_message }
		: {}),
});

// --- Catalog search ---

/** Wire DTO for a catalog search query (mirrors Rust `CatalogQuery`). */
export interface CatalogSearchRequestDTO {
	readonly q?: string;
	readonly category?: string;
	readonly tag?: string;
	readonly platform?: string;
	readonly limit?: number;
	readonly offset?: number;
}

/** Wire DTO for a published catalog entry (mirrors Rust `CatalogEntryDto`, v1 wire = camelCase). */
export interface CatalogSearchItemDTO {
	readonly contentId: string;
	readonly revision: number;
	readonly type: string;
	readonly title: string;
	readonly description?: string;
	readonly category?: string;
	readonly tags?: string[];
	readonly platforms: string[];
	readonly compatibility?: {
		readonly minAppVersion?: string;
		readonly maxAppVersion?: string;
	};
	readonly author: { readonly name: string; readonly url?: string };
	readonly license: {
		readonly id: string;
		readonly name?: string;
		readonly url?: string;
	};
	readonly files: ReadonlyArray<{
		readonly name: string;
		readonly size: number;
		readonly sha256: string;
	}>;
	readonly thumbnailUrl?: string;
	readonly publishedAt: string;
}

/** Wire DTO for a catalog search response (mirrors Rust `CatalogSearchResult`). */
export interface CatalogSearchResultDTO {
	readonly items: CatalogSearchItemDTO[];
	readonly total: number;
	readonly limit: number;
	readonly offset: number;
}

/** Method for searching the preset catalog via the Rust HTTP client. */
export const CatalogSearchMethod: OnlineRuntimeMethod<
	CatalogSearchRequestDTO,
	CatalogSearchResultDTO
> = {
	name: "online.catalog.search",
};

/** Narrow a wire content-type string onto the v1 contract enum. */
const toCatalogContentType = (value: string): CatalogContentType | undefined =>
	(CATALOG_CONTENT_TYPES as readonly string[]).includes(value)
		? (value as CatalogContentType)
		: undefined;

/** Narrow optional wire app bounds onto the domain shape (null = absent). */
const toPackageCompatibility = (
	compatibility: CatalogSearchItemDTO["compatibility"],
): PackageCompatibility | undefined => {
	if (compatibility === null || compatibility === undefined) return undefined;
	const min = compatibility.minAppVersion;
	const max = compatibility.maxAppVersion;
	if (
		(min === null || min === undefined) &&
		(max === null || max === undefined)
	)
		return undefined;
	return {
		...(min !== null && min !== undefined ? { minAppVersion: min } : {}),
		...(max !== null && max !== undefined ? { maxAppVersion: max } : {}),
	};
};

/**
 * Map a wire DTO row to the domain model (`PresetSearchItem`).
 *
 * The wire shape is the v1 catalog contract (`docs/architecture/catalog/schemas/
 * catalog-entry.schema.json`, camelCase); the domain model lives in
 * `online/contract.ts`. Wire DTOs must never reach the UI — this boundary is
 * the only conversion point. Optional wire fields serialize as `null` (serde
 * Option), so absent-checks must treat `null` as absent.
 */
export const mapCatalogSearchItem = (
	item: CatalogSearchItemDTO,
): PresetSearchItem => ({
	presetId: item.contentId,
	revision: item.revision,
	name: item.title,
	...(toCatalogContentType(item.type) !== undefined
		? { type: toCatalogContentType(item.type) }
		: {}),
	...(item.description !== null && item.description !== undefined
		? { description: item.description }
		: {}),
	...(item.category !== null && item.category !== undefined
		? { category: item.category }
		: {}),
	...(item.tags !== null && item.tags !== undefined && item.tags.length > 0
		? { tag: [...item.tags] }
		: {}),
	platforms: [...(item.platforms ?? [])],
	...(toPackageCompatibility(item.compatibility) !== undefined
		? { compatibility: toPackageCompatibility(item.compatibility) }
		: {}),
	author: { ...item.author },
	license: { ...item.license },
	...(item.thumbnailUrl !== null && item.thumbnailUrl !== undefined
		? { thumbnailUrl: item.thumbnailUrl }
		: {}),
	publishedAt: item.publishedAt,
	...(isPackageArchiveItem(item) ? { packageArchive: true } : {}),
});

/**
 * The v1 read contract carries no explicit package marker: community
 * (ADR-0009) entries always distribute one archive named
 * `{contentId}-r{revision}.zip`, while official Git-managed entries serve
 * loose asset files. The download descriptor resolves `files[0]`, so the
 * primary file name is the routing signal for the install pipeline.
 */
const isPackageArchiveItem = (item: CatalogSearchItemDTO): boolean =>
	item.files?.[0]?.name.toLowerCase().endsWith(".zip") === true;

/** Map a wire catalog search result to the domain shape used by the UI. */
export const mapCatalogSearchResult = (
	result: CatalogSearchResultDTO,
): { items: PresetSearchItem[] } => ({
	items: result.items.map(mapCatalogSearchItem),
});

// --- Download ---

/** Wire DTO for a preset record committed after the asset is on disk (mirrors Rust `PresetRecord`). */
export interface PresetRecordDTO {
	readonly id: string;
	readonly type: string;
	readonly title: string;
	readonly file_path: string;
	readonly description?: string;
	readonly category?: string;
	readonly source_catalog_id: string;
}

/** Wire DTO for `online.download` request (mirrors Rust `DownloadRequest`). */
export interface DownloadRequestDTO {
	readonly preset_id: string;
	readonly destination: string;
	readonly record: PresetRecordDTO;
}

/** Wire DTO for `online.download` response (mirrors Rust `DownloadResponse`). */
export interface DownloadResponseDTO {
	readonly bytes_written: number;
	readonly sha256: string;
	readonly final_url: string;
	readonly destination: string;
}

/**
 * Method for installing a catalog preset entirely inside the Rust runtime:
 * the signed URL is resolved, the body is downloaded and verified into a
 * same-directory transaction, and the record is committed locally. The
 * caller supplies only the cloud preset id, destination path, and record.
 */
export const DownloadMethod: OnlineRuntimeMethod<
	DownloadRequestDTO,
	DownloadResponseDTO
> = {
	name: "online.download",
};

// --- Offline policy ---

/** Online operations subject to the offline policy (mirrors Rust `OnlineOperation`). */
export type OnlineOperation =
	| "connectivity-check"
	| "catalog-search"
	| "download"
	| "search-cache";

/** What an operation may do under the current connectivity state (mirrors Rust `OfflineDecision`). */
export type OfflineDecision = "proceed" | "cache-only" | "fail-offline";

/**
 * Apply the offline policy to a single operation (mirrors Rust
 * `offline::decide`). While offline only download is blocked; the
 * connectivity check and search cache stay local, and catalog search
 * degrades to the persistent cache.
 */
export const decideOfflinePolicy = (
	state: ConnectivityState,
	operation: OnlineOperation,
): OfflineDecision => {
	if (state !== "offline") {
		return "proceed";
	}
	switch (operation) {
		case "download":
			return "fail-offline";
		case "catalog-search":
			return "cache-only";
		default:
			return "proceed";
	}
};

// --- Catalog packages (ADR-0009 public catalog install) ---

/**
 * Install request payload for `online.package.install` (mirrors Rust
 * `OnlinePackageInstallRequest`). The worker resolves the download
 * descriptor, verifies the archive, reads `ty-plus.manifest.json`, and
 * commits the payload — the caller only names the content.
 */
export interface OnlinePackageInstallRequestDTO {
	readonly contentId: string;
	readonly appVersion?: string;
}

/** App compatibility bounds recorded from the package manifest. */
interface PackageCompatibilityDTO {
	readonly minAppVersion?: string;
	readonly maxAppVersion?: string;
}

/** One verified payload file recorded at install time. */
interface InstalledPackageFileDTO {
	readonly path: string;
	readonly size: number;
	readonly sha256: string;
}

/**
 * Locally recorded state of one installed catalog package
 * (mirrors Rust `InstalledPackageRecord`, camelCase wire).
 */
export interface InstalledPackageRecordDTO {
	readonly contentId: string;
	readonly revision: number;
	readonly version: string;
	readonly type: string;
	readonly title: string;
	readonly description?: string;
	readonly licenseId: string;
	readonly platforms: string[];
	readonly compatibility?: PackageCompatibilityDTO;
	readonly files: InstalledPackageFileDTO[];
	readonly payloadDir: string;
	readonly installedAt: string;
}

/** `online.package.list` request payload — always an empty object. */
export type OnlinePackageListRequestDTO = Record<string, never>;

/** `online.package.list` response payload. */
export interface OnlinePackageListResponseDTO {
	readonly items: InstalledPackageRecordDTO[];
}

/** Update-check request payload for `online.package.check-updates`. */
export interface OnlinePackageCheckUpdatesRequestDTO {
	readonly appVersion?: string;
}

/** Update-check outcome states (mirrors Rust `PackageUpdateState`, snake_case). */
type PackageUpdateStateDTO =
	| "up_to_date"
	| "update_available"
	| "incompatible"
	| "revoked"
	| "offline"
	| "error";

/** One installed package's update-check result. */
export interface PackageStatusItemDTO {
	readonly contentId: string;
	readonly state: PackageUpdateStateDTO;
	readonly installedRevision: number;
	readonly installedVersion: string;
	readonly latestRevision?: number;
}

/** `online.package.check-updates` response payload. */
export interface OnlinePackageCheckUpdatesResponseDTO {
	readonly items: PackageStatusItemDTO[];
}

/** Uninstall request payload for `online.package.uninstall`. */
export interface OnlinePackageUninstallRequestDTO {
	readonly contentId: string;
}

/** `online.package.uninstall` response payload. */
export interface OnlinePackageUninstallResponseDTO {
	readonly contentId: string;
	readonly removed: boolean;
}

/** Method for installing a public-catalog package inside the Rust runtime. */
export const PackageInstallMethod: OnlineRuntimeMethod<
	OnlinePackageInstallRequestDTO,
	InstalledPackageRecordDTO
> = {
	name: "online.package.install",
};

/** Method for listing locally installed catalog packages. Local-only. */
export const PackageListMethod: OnlineRuntimeMethod<
	OnlinePackageListRequestDTO,
	OnlinePackageListResponseDTO
> = {
	name: "online.package.list",
};

/** Method for checking installed packages against the catalog. */
export const PackageCheckUpdatesMethod: OnlineRuntimeMethod<
	OnlinePackageCheckUpdatesRequestDTO,
	OnlinePackageCheckUpdatesResponseDTO
> = {
	name: "online.package.check-updates",
};

/** Method for uninstalling a catalog package. Local-only. */
export const PackageUninstallMethod: OnlineRuntimeMethod<
	OnlinePackageUninstallRequestDTO,
	OnlinePackageUninstallResponseDTO
> = {
	name: "online.package.uninstall",
};

/** Map a wire install record to the domain shape used by the UI. */
export const mapInstalledPackageRecord = (
	record: InstalledPackageRecordDTO,
): InstalledPackage => ({
	contentId: record.contentId,
	revision: record.revision,
	version: record.version,
	type: record.type,
	title: record.title,
	...(record.description !== undefined && record.description !== null
		? { description: record.description }
		: {}),
	licenseId: record.licenseId,
	platforms: [...record.platforms],
	...(record.compatibility !== undefined
		? {
				compatibility: {
					...(record.compatibility.minAppVersion !== undefined
						? { minAppVersion: record.compatibility.minAppVersion }
						: {}),
					...(record.compatibility.maxAppVersion !== undefined
						? { maxAppVersion: record.compatibility.maxAppVersion }
						: {}),
				},
			}
		: {}),
	files: record.files.map((file) => ({ ...file })),
	payloadDir: record.payloadDir,
	installedAt: record.installedAt,
});

/** Map a wire update-check item to the domain shape used by the UI. */
export const mapPackageStatusItem = (
	item: PackageStatusItemDTO,
): PackageUpdateStatus => ({
	contentId: item.contentId,
	state: item.state,
	installedRevision: item.installedRevision,
	installedVersion: item.installedVersion,
	...(item.latestRevision !== undefined
		? { latestRevision: item.latestRevision }
		: {}),
});
