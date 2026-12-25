import { evalScript } from "@/management/ae/cep/bridge/eval";
import { i18n } from "@/management/i18n/index";
import { resolveCatalogAssetLayout } from "@/management/online/catalog/download/detection";
import { sanitizeOnlineErrorMessage } from "@/management/online/catalog/sanitize-error";
import type {
	CatalogEntryFile,
	PresetSearchItem,
	PresetSearchParams,
} from "@/management/online/contract";
import type { Preset } from "@/management/preset/contract";
import { joinPath } from "@/management/storage/file";
import { createLocalPresetCatalogId } from "@/management/storage/ids";
import { assertOpaqueId } from "@/management/storage/ids.assert";
import { getDataServices } from "@/management/workspace/core/services";

export type CatalogSearchResult = {
	items: PresetSearchItem[];
};

export type DownloadProgress = {
	stage: "fetch" | "download" | "write" | "icon" | "register";
	bytesLoaded?: number;
	bytesTotal?: number;
};

type DownloadProgressCallback = ((event: DownloadProgress) => void) | undefined;

export const searchCatalog = async (
	params: PresetSearchParams,
): Promise<CatalogSearchResult> => {
	const { gateway } = getDataServices();
	if (!gateway.searchPresets) {
		return { items: [] };
	}
	const result = await gateway.searchPresets(params);
	return result;
};

export const importPreset = async (
	win: Window,
	presetId: string,
	onProgress?: DownloadProgressCallback,
): Promise<boolean> => {
	const { presetRepo } = getDataServices();

	// Check if already downloaded locally: a row whose `data.sourceCatalogId`
	// points at the same cloud preset id. UUIDs are opaque, so we cannot
	// derive a deterministic id from `presetId`; scan the local store.
	if (findLocalBySourceCatalogId(presetRepo, presetId)) {
		return true;
	}

	// If not downloaded yet, download the preset
	try {
		await downloadAndInstallPreset(win, presetId, onProgress);
		return true;
	} catch (error) {
		console.error(
			`Failed to import preset ${presetId}: ${sanitizeOnlineErrorMessage(
				error instanceof Error ? error.message : String(error),
			)}`,
		);
		return false;
	}
};

export const syncCatalog = async () => {
	const { cloudSync } = getDataServices();
	return cloudSync.syncPresets();
};

export type InstallResult = {
	preset: Preset;
	stage?: DownloadProgress;
};

/**
 * Download options sourced from the market search row. The preset body is
 * fetched and installed inside the Rust runtime (`online.download`), so the
 * TS side only supplies the catalog metadata that determines the managed
 * destination (declared `files[]` + revision).
 */
export type DownloadOptions = {
	title?: string;
	category?: string;
	description?: string;
	thumbnailUrl?: string;
	/**
	 * Declared asset files and revision from the catalog entry. The managed
	 * destination is keyed by content id + revision and named after the
	 * declared file — display metadata never decides the save identity.
	 */
	files?: CatalogEntryFile[];
	revision?: number;
};

export const downloadAndInstallPreset = async (
	win: Window,
	presetId: string,
	onProgress?: DownloadProgressCallback,
	options?: DownloadOptions,
): Promise<InstallResult> => {
	// Ask confirmation before downloading
	const confirmed = await evalScript(
		win,
		`confirm(${JSON.stringify(i18n.t("online:catalog.downloadConfirm"))})`,
	);
	if (String(confirmed).trim() !== "true") {
		throw new Error(i18n.t("online:catalog.downloadCancelled"));
	}

	const { gateway, presetRepo, resolveSystemPaths } = getDataServices();
	if (!gateway.downloadPreset) {
		throw new Error(i18n.t("online:catalog.downloadUnavailable"));
	}

	const systemPaths = resolveSystemPaths();
	if (!systemPaths) {
		throw new Error(i18n.t("online:catalog.systemPathsUnavailable"));
	}

	onProgress?.({ stage: "fetch" });

	const title = options?.title?.trim() || presetId;
	const resolution = resolveCatalogAssetLayout({
		presetId,
		revision: options?.revision ?? Number.NaN,
		files: options?.files,
	});
	if (!resolution.ok) {
		throw new Error(i18n.t("online:catalog.downloadUnsupported"));
	}
	const {
		fileName,
		presetType: effectiveType,
		destinationDir,
	} = resolution.layout;
	// The worker's session managed root is `<support_root>/ty-plus`, where
	// `support_root` is ExtendScript `Folder.userData.fsName` — the same
	// value the host bundle reports in `getHostContext`. Resolve it through
	// evalScript so the recorded filePath always matches where the runtime
	// actually commits the bytes (locator-relocated trees do not apply to
	// `online.download`).
	const supportRoot = String(
		(await evalScript(win, "Folder.userData.fsName", 10_000)) ?? "",
	).trim();
	if (!supportRoot) {
		throw new Error(i18n.t("online:catalog.systemPathsUnavailable"));
	}
	const { destination, filePath } = resolveCatalogDownloadPaths(
		supportRoot,
		destinationDir,
		fileName,
	);
	if (!filePath || filePath.includes("undefined")) {
		throw new Error(
			i18n.t("online:catalog.invalidDownloadPath", { path: filePath }),
		);
	}

	// The local record id is generated here and reused as the preset id, so
	// the in-memory repository row and any future record commit share one id.
	const localId = createLocalPresetCatalogId();
	assertOpaqueId(localId);

	onProgress?.({ stage: "download", bytesLoaded: 0, bytesTotal: 0 });
	await gateway.downloadPreset({
		presetId,
		destination,
	});

	onProgress?.({ stage: "register" });
	const preset: Preset = {
		id: localId,
		type: effectiveType,
		title,
		filePath,
		// `sourceCatalogId` is the only cloud data stashed — future dedup
		// lookups match on it.
		data: { sourceCatalogId: presetId },
		...(options?.description
			? {
					description: i18n.t("online:catalog.downloadedDescription", {
						description: options.description,
					}),
				}
			: {}),
		// Description image is stored as a URL reference, not a local
		// download — the gallery already hosts the asset.
		...(options?.thumbnailUrl
			? { descriptionImage: options.thumbnailUrl }
			: {}),
	};

	await presetRepo.upsertLocalPreset(preset);

	// Show completion alert
	await evalScript(
		win,
		`alert(${JSON.stringify(i18n.t("online:catalog.downloadComplete"))})`,
	);

	return { preset };
};

/**
 * Check if a preset is already downloaded locally.
 * Returns true when a local row has `data.sourceCatalogId === presetId`.
 */
export const isPresetDownloadedLocally = async (
	presetId: string,
): Promise<boolean> => {
	const { presetRepo } = getDataServices();
	return Boolean(findLocalBySourceCatalogId(presetRepo, presetId));
};

/**
 * Scan the local store for a row whose `data.sourceCatalogId` matches the
 * given cloud preset id. UUIDs are opaque so we cannot derive a deterministic
 * id from the cloud preset id; this is the supported way to look up the
 * local copy of a downloaded catalog preset.
 */
const findLocalBySourceCatalogId = (
	presetRepo: {
		listLocalPresets(): Preset[];
	},
	presetId: string,
): Preset | null => {
	const locals = presetRepo.listLocalPresets();
	return locals.find((row) => row.data?.sourceCatalogId === presetId) ?? null;
};

/**
 * Catalog downloads are committed by the Rust runtime (`online.download`),
 * which only writes below the session managed root (`<support_root>/
 * ty-plus`, `support_root` = ExtendScript `Folder.userData`). The wire
 * `destination` is therefore managed-root-relative; the absolute
 * `filePath` recorded on the preset row is the same location resolved
 * client-side. Host install roots (Scripts/Presets/Plug-ins) are outside
 * the managed root and unreachable from the worker — downloaded assets
 * stay runnable via `$.evalFile`/preset apply from the managed `downloads/`
 * directory.
 */
const resolveCatalogDownloadPaths = (
	supportRoot: string,
	destinationDir: string,
	fileName: string,
): { destination: string; filePath: string } => {
	const managedRoot = joinPath(supportRoot, "ty-plus");
	const destination = `${destinationDir}/${fileName}`;
	const filePath = joinPath(managedRoot, destinationDir, fileName);
	return { destination, filePath };
};
