import { evalScript } from "@/management/ae/cep/bridge/eval";
import { i18n } from "@/management/i18n/index";
import {
	OperationWorkerAttemptError,
	OperationWorkerError,
} from "@/management/ipc/operation-worker/runner/executor";
import { resolveCatalogAssetLayout } from "@/management/online/catalog/download/detection";
import type {
	CatalogEntryFile,
	PresetDownloadResult,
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

export const syncCatalog = async () => {
	const { cloudSync } = getDataServices();
	return cloudSync.syncPresets();
};

type InstallResult = {
	preset: Preset;
	alreadyInstalled: boolean;
};

export class CatalogDownloadOutcomeUnknownError extends Error {
	constructor() {
		super(i18n.t("online:catalog.downloadOutcomeUnknown"));
		this.name = "CatalogDownloadOutcomeUnknownError";
	}
}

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
	onProgress: DownloadProgressCallback,
	options: DownloadOptions,
): Promise<InstallResult> => {
	const { gateway, presetRepo, resolveSystemPaths } = getDataServices();
	if (!gateway.downloadPreset) {
		throw new Error(i18n.t("online:catalog.downloadUnavailable"));
	}

	const systemPaths = resolveSystemPaths();
	if (!systemPaths) {
		throw new Error(i18n.t("online:catalog.systemPathsUnavailable"));
	}

	onProgress?.({ stage: "fetch" });

	const title = options.title?.trim() || presetId;
	const resolution = resolveCatalogAssetLayout({
		presetId,
		revision: options.revision ?? Number.NaN,
		files: options.files,
	});
	if (!resolution.ok) {
		throw new Error(i18n.t("online:catalog.downloadUnsupported"));
	}
	const {
		expected,
		presetType: effectiveType,
		destinationDir,
	} = resolution.layout;
	const existing = (await presetRepo.list()).find(
		(row) => row.data?.sourceCatalogId === presetId,
	);
	if (existing) return { preset: existing, alreadyInstalled: true };

	// The worker's session managed root is `<support_root>/ty-plus`, where
	// `support_root` is ExtendScript `Folder.userData.fsName` — the same
	// value the host bundle reports in `getHostContext`. Resolve it through
	// evalScript so the recorded filePath always matches where the runtime
	// actually commits the bytes (locator-relocated trees do not apply to
	// `online.download`).
	const supportRoot = String(
		(await evalScript(win, "Folder.userData.fsName", 10_000)) ?? "",
	).trim();
	if (!/^(?:[a-zA-Z]:[/\\]|\\\\|\/)/.test(supportRoot)) {
		throw new Error(i18n.t("online:catalog.systemPathsUnavailable"));
	}
	const { destination, filePath } = resolveCatalogDownloadPaths(
		supportRoot,
		destinationDir,
		expected.fileName,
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

	onProgress?.({
		stage: "download",
		bytesLoaded: 0,
		bytesTotal: expected.sizeBytes,
	});
	let receipt: PresetDownloadResult;
	try {
		receipt = await gateway.downloadPreset({ presetId, destination, expected });
	} catch (error) {
		if (error instanceof OperationWorkerError && error.code === "conflict") {
			throw new Error(i18n.t("online:catalog.downloadSelectionChanged"));
		}
		if (
			error instanceof OperationWorkerAttemptError &&
			error.attempt.accepted &&
			(error.attempt.commitObserved ||
				error.code === "timeout" ||
				error.code === "worker_crashed" ||
				error.code === "worker_forced_termination" ||
				error.code === "protocol_violation")
		) {
			throw new CatalogDownloadOutcomeUnknownError();
		}
		throw error;
	}
	if (
		receipt.destination !== destination ||
		receipt.bytesWritten !== expected.sizeBytes ||
		typeof receipt.sha256 !== "string" ||
		receipt.sha256.toLowerCase() !== expected.sha256.toLowerCase()
	) {
		throw new Error(i18n.t("online:catalog.downloadReceiptMismatch"));
	}

	onProgress?.({ stage: "register" });
	const preset: Preset = {
		id: localId,
		type: effectiveType,
		title,
		filePath,
		// `sourceCatalogId` is the only cloud data stashed — future dedup
		// lookups match on it.
		data: { sourceCatalogId: presetId },
		...(options.description
			? {
					description: i18n.t("online:catalog.downloadedDescription", {
						description: options.description,
					}),
				}
			: {}),
		// Description image is stored as a URL reference, not a local
		// download — the gallery already hosts the asset.
		...(options.thumbnailUrl ? { descriptionImage: options.thumbnailUrl } : {}),
	};

	try {
		await presetRepo.upsertLocalPreset(preset);
	} catch {
		// The write may have reached disk before the repository reported an error.
	}
	let registered: Preset | undefined;
	try {
		registered = await presetRepo.getById(localId);
	} catch {
		throw new CatalogDownloadOutcomeUnknownError();
	}
	if (
		registered?.id !== localId ||
		registered.filePath !== preset.filePath ||
		registered.type !== preset.type ||
		registered.data?.sourceCatalogId !== presetId
	) {
		throw new CatalogDownloadOutcomeUnknownError();
	}
	return { preset: registered, alreadyInstalled: false };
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
