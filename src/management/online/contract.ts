// Cloud gateway contract and related types

import type { Preset } from "@/management/preset/contract";

/** Archive `listNotifications` / Ty Plus Edge notification list row.
 *  `severity` / `url` are carried by the R0 static notification feed
 *  (docs/architecture/feeds.md); the backend path leaves them undefined. */
export type NotificationSummary = {
	notificationId: string;
	name: string;
	summary?: string;
	category?: string;
	publishedAt?: string;
	severity?: "info" | "warning" | "critical";
	url?: string;
};

/** `GET /preset/search`  Earchive `presets-api-port` equivalent query */
export type PresetSearchParams = {
	q?: string;
	category?: string;
	tag?: string;
	platform?: string;
	limit?: number;
	offset?: number;
};

/**
 * Catalog content kinds shared by the v1 catalog contract
 * (`catalog-entry.schema.json`) and the ADR-0009 package manifest.
 */
export type CatalogContentType = "preset" | "script" | "plugin" | "footage";

/** Every catalog content type the v1 contract admits. */
export const CATALOG_CONTENT_TYPES: readonly CatalogContentType[] = [
	"preset",
	"script",
	"plugin",
	"footage",
];

/** One declared asset file of a catalog entry (`catalog-entry.schema.json` `files[]`). */
export type CatalogEntryFile = {
	name: string;
	size: number;
	sha256: string;
};

/** Published catalog entry (public API contract v1, `catalog-entry.schema.json`). */
export type PresetSearchItem = {
	presetId: string;
	revision: number;
	name: string;
	/** Catalog content type. Absent only for legacy/fixture rows. */
	type?: CatalogContentType;
	description?: string;
	category?: string;
	tag?: string[];
	platforms: string[];
	/** App compatibility bounds declared by the catalog entry. */
	compatibility?: PackageCompatibility;
	/**
	 * Declared asset files for this revision. The loose-file install path
	 * (`online.download`) requires exactly one supported file; package
	 * entries distribute their payload via `online.package.*` instead.
	 */
	files?: CatalogEntryFile[];
	author: { name: string; url?: string };
	license: { id: string; name?: string; url?: string };
	thumbnailUrl?: string;
	publishedAt: string;
	/**
	 * Optional publisher identity (ADR-0009). Present only on
	 * community-published entries; official Git-managed entries omit it
	 * (`catalog-entry.schema.json`). This provenance marker is also the
	 * distribution-form signal: every community entry distributes an
	 * ADR-0009 package archive installed via `online.package.*`, while
	 * official entries serve loose catalog files installed via
	 * `online.download`.
	 */
	creatorId?: string;
};

/** Download descriptor for one published revision (`download-descriptor.schema.json`). */
type PresetDownload = {
	url: string;
	sha256: string;
	sizeBytes: number;
	fileName: string;
	revision: number;
	expiresAt?: string;
};

/**
 * NET-010: install a catalog preset entirely inside the Rust runtime. The
 * signed URL is resolved, the body is downloaded and verified, and the file
 * is committed to the managed-root-relative destination inside
 * `online.download`. The catalog supplies the selected asset identity for
 * verification before commit. The caller registers the local preset once
 * the runtime succeeds and the receipt matches. Earlier callers can still
 * resolve a download by preset id alone.
 */
export type CatalogAssetSelection = {
	revision: number;
	fileName: string;
	sizeBytes: number;
	sha256: string;
};

export type PresetDownloadRequest = {
	presetId: string;
	destination: string;
	expected?: CatalogAssetSelection;
};

/** Result of a runtime-backed preset install (`online.download` response). */
export type PresetDownloadResult = {
	bytesWritten: number;
	sha256: string;
	finalUrl: string;
	destination: string;
};

// --- Catalog packages (ADR-0009 public catalog install) ---

/** App compatibility bounds recorded from the package manifest. */
export type PackageCompatibility = {
	minAppVersion?: string;
	maxAppVersion?: string;
};

/** One verified payload file recorded at install time. */
type InstalledPackageFile = {
	path: string;
	size: number;
	sha256: string;
};

/**
 * Locally recorded state of one installed public-catalog package
 * (`online.package.list` / install response, domain shape).
 */
export type InstalledPackage = {
	contentId: string;
	revision: number;
	version: string;
	type: string;
	title: string;
	description?: string;
	licenseId: string;
	platforms: string[];
	compatibility?: PackageCompatibility;
	files: InstalledPackageFile[];
	payloadDir: string;
	installedAt: string;
};

/** Update-check outcome for one installed package (snake_case wire states). */
type PackageUpdateState =
	| "up_to_date"
	| "update_available"
	| "incompatible"
	| "revoked"
	| "offline"
	| "error";

/** One installed package's update-check result (`online.package.check-updates`). */
export type PackageUpdateStatus = {
	contentId: string;
	state: PackageUpdateState;
	installedRevision: number;
	installedVersion: string;
	latestRevision?: number;
};

/** Request for `online.package.install` — only the content id is required. */
export type PackageInstallRequest = {
	contentId: string;
	appVersion?: string;
};

/** Typed failure kinds surfaced by catalog package operations. */
export type PackageOperationFailure =
	| "offline"
	| "not-found"
	| "incompatible"
	| "integrity"
	| "invalid-package"
	| "unsafe-archive"
	| "remote"
	| "storage"
	| "cancelled"
	| "unavailable";

/** Error thrown by catalog package operations with an explicit failure kind. */
export class CatalogPackageError extends Error {
	readonly kind: PackageOperationFailure;
	readonly retryable: boolean;

	constructor(
		kind: PackageOperationFailure,
		message: string,
		retryable = false,
	) {
		super(message);
		this.name = "CatalogPackageError";
		this.kind = kind;
		this.retryable = retryable;
	}
}

/** `POST /preset/:id/upload-url` */
type PresetUpload = {
	url: string;
	path?: string;
	method?: "PUT";
	token?: string;
	expiresIn?: number;
};

export type TyPlusHealthResponse = {
	ok: boolean;
};

/** `POST /reports`  Ebody extensible per project */
type ReportCreateRequest = Record<string, unknown>;

type ReportCreateResponse = {
	reportId: string;
	notion: "ok" | "failed";
};

/** `GET /public-links/:key` — resolves a documentation URL by stable key. */
export type PublicLink = {
	key: string;
	url: string;
	label?: string;
	updatedAt?: string;
};

type SyncState = "idle" | "syncing" | "ready" | "error";

export type SyncStatus = {
	provider: "supabase";
	state: SyncState;
	label: string;
	checkedAt: string;
	errorMessage?: string;
};

// CloudPresetMutation is similar to Preset but kept separate for cloud-specific operations
type CloudPresetMutation = {
	id: string;
	type: "preset" | "script" | "plugin" | "footage";
	title: string;
	filePath: string;
	description?: string;
	descriptionImage?: string;
	icon?: Preset | string;
	data?: Record<string, unknown>;
};

export interface CloudGateway {
	provider: "supabase";
	/**
	 * True only on the offline fixture gateway (the no-runtime fallback).
	 * The runtime-backed gateway leaves this unset. UI surfaces use this to
	 * render placeholder content with a visible "fixture" badge so users
	 * can distinguish mock data from real online content.
	 */
	readonly isFixture?: true;
	getMediaBaseUrl?(): string | undefined;
	/** `GET /health` */
	healthCheck?(): Promise<TyPlusHealthResponse>;
	/**
	 * Optional (legacy compat). Archive Ty Plus contract does **not depend on `GET /presets`**.
	 * Market search uses `searchPresets`; single item uses `resolvePreset`.
	 */
	listPresets?(): Promise<Preset[]>;
	resolvePreset(presetId: string): Promise<Preset>;
	publishPreset?(preset: CloudPresetMutation): Promise<Preset>;
	updatePreset?(preset: CloudPresetMutation): Promise<Preset>;
	deletePreset?(presetId: string): Promise<void>;
	/** `GET /preset/search` Earchive `{ items }` */
	searchPresets?(
		params: PresetSearchParams,
	): Promise<{ items: PresetSearchItem[] }>;
	/** Signed download URL (Storage etc.) */
	getPresetDownloadUrl?(
		presetId: string,
		options?: { redirect?: boolean },
	): Promise<PresetDownload>;
	/**
	 * NET-010: install a preset via the Rust runtime. The signed URL
	 * resolution, download, integrity check, and local install all happen
	 * inside the runtime; the TS side never fetches the preset body.
	 */
	downloadPreset?(
		request: PresetDownloadRequest,
	): Promise<PresetDownloadResult>;
	/**
	 * ADR-0009: install a public-catalog package inside the Rust runtime.
	 * The worker resolves the descriptor, verifies sha256/sizeBytes, reads
	 * `ty-plus.manifest.json`, and commits the payload under the managed
	 * `packages/` root. Failures surface as `CatalogPackageError` with an
	 * explicit kind (offline / not-found / incompatible / integrity /
	 * unsafe-archive / remote / storage / cancelled).
	 */
	installPackage?(request: PackageInstallRequest): Promise<InstalledPackage>;
	/**
	 * List locally installed catalog packages. Local-only: works with no
	 * catalog configuration and while offline.
	 */
	listPackages?(): Promise<{ items: InstalledPackage[] }>;
	/**
	 * Compare installed packages against the catalog. When the remote
	 * boundary is unconfigured every item reports `state: "offline"`.
	 */
	checkPackageUpdates?(
		appVersion?: string,
	): Promise<{ items: PackageUpdateStatus[] }>;
	/**
	 * Remove a catalog package's payload revisions and record. Local-only:
	 * works with no catalog configuration and while offline.
	 */
	uninstallPackage?(
		contentId: string,
	): Promise<{ contentId: string; removed: boolean }>;
	/** Signed upload URL (Storage etc.) */
	getPresetUploadUrl?(
		presetId: string,
		options?: { filename?: string; contentType?: string },
	): Promise<PresetUpload>;
	/** `GET …/notifications` Earchive `notifications-api-port` equivalent `{ items }` expected */
	listNotifications?(): Promise<NotificationSummary[]>;
	getNotificationBlocks?(notificationId: string): Promise<unknown[]>;
	/** `POST /reports` */
	submitReport?(body: ReportCreateRequest): Promise<ReportCreateResponse>;
	/** `GET /public-links/:key` */
	getPublicLink?(key: string): Promise<PublicLink>;
}
