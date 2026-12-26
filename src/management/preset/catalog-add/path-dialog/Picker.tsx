import {
	browserEmptyClass,
	DialogBody,
	dialogContentClass,
	dialogFooterClass,
} from "@ty-plus/ui";
import {
	type JSX,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { DialogShell } from "@/management/dialog";
import { useDialogClose } from "@/management/dialog/useClose";
import { i18n } from "@/management/i18n/index";
import { createPresetFromFile } from "@/management/preset/authoring/request";
import { ArchiveDetailsSection } from "@/management/preset/catalog-add/archive-browser/DetailsSection";
import { FolderTabs } from "@/management/preset/catalog-add/archive-browser/FolderTabs";
import {
	createArchiveIconDraft,
	iconDraftToPresetIcon,
} from "@/management/preset/catalog-add/archive-browser/icon";
import type { ArchiveListRow } from "@/management/preset/catalog-add/archive-browser/loadEntries";
import { loadArchiveRows } from "@/management/preset/catalog-add/archive-browser/loadEntries";
import {
	normalizeFsPath,
	PRESET_ADD_DRIVES_PATH,
	type PresetAddFolderType,
} from "@/management/preset/catalog-add/archive-browser/types";
import { PathDialogPathFieldRow } from "@/management/preset/catalog-add/path-dialog/FieldRow";
import { PathDialogFooterActions } from "@/management/preset/catalog-add/path-dialog/FooterActions";
import { PathDialogIconSection } from "@/management/preset/catalog-add/path-dialog/IconSection";
import { PathDialogNameField } from "@/management/preset/catalog-add/path-dialog/NameField";
import { readUserHomeOrFallback } from "@/management/preset/catalog-add/paths/browseStartDir";
import { parseRootPathsFromSettingsJson } from "@/management/preset/catalog-add/paths/parseRoot";
import { verifyAndUpsertPreset } from "@/management/preset/catalog-add/paths/verifyAndUpsert";
import type { Preset } from "@/management/preset/contract";
import { tracePresetLifecycle } from "@/management/preset/execution/lifecycle-trace";
import type { FileEntry } from "@/management/storage/entries/FileEntryList";
import { FileEntryList } from "@/management/storage/entries/FileEntryList";
import { createLocalPresetCatalogId } from "@/management/storage/ids";
import { assertOpaqueId } from "@/management/storage/ids.assert";
import {
	canUseCepNodeFileBrowser,
	createCepNodeFileBrowserService,
} from "@/management/storage/services/fileBrowserService";
import { readSettings } from "@/management/workspace/persistence/store";
import { notifyPanelsAfterPresetSave } from "@/management/workspace/placement/disk/notifyPanelsAfterPresetSave";
import { css } from "@/styled-system/css";

const derivePresetNameFromFilePath = (path: string): string => {
	const base = path.split(/[/\\]/).pop() ?? "";
	return base.replace(/\.[^/.]+$/, "");
};

type DroppedFile = {
	path: string;
	name: string;
	isDirectory: boolean;
};

const rootPathForTab = (
	roots: { presetRoot: string; scriptRoot: string; pluginRoot: string },
	tab: PresetAddFolderType,
): string => {
	if (tab === "presets") return roots.presetRoot;
	if (tab === "scripts") return roots.scriptRoot;
	if (tab === "plugins") return roots.pluginRoot;
	return "";
};

const browserContainerClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexShrink: "0",
	flexDirection: "column",
});

/**
 * Issue #793: the file list keeps its fixed 208px browsing area, but the
 * empty states (no CEP Node / no configured root) are single-line
 * messages — reserving the full height pushed Details and Icon a third
 * of the dialog down for no content. The empty well collapses to a
 * compact strip instead.
 */
const browserListAreaClass = css({
	height: "52",
	minHeight: "48",
});

const browserEmptyAreaClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	minHeight: "12",
});

const formColumnClass = css({
	display: "flex",
	minWidth: "0",
	flexDirection: "column",
	gap: "3",
});

const errorClass = css({
	display: "flex",
	alignItems: "center",
	gap: "2",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "status.error",
	backgroundColor: "status.error/10",
	paddingInline: "3",
	paddingBlock: "2",
	fontSize: "xs",
	color: "status.error",
});

function BrowserContent(props: {
	cepBrowser: boolean;
	emptyConfigured: boolean;
	activeTab: PresetAddFolderType;
	loadingFiles: boolean;
	browserEntries: FileEntry[];
	canGoUp: boolean;
	selectedPath: string;
	onGoUp: () => void;
	onEntryClick: (entry: FileEntry) => void;
	onEntryActivate: (entry: FileEntry) => void;
	onToggleFileSelected: (path: string) => void;
}): JSX.Element {
	const {
		cepBrowser,
		emptyConfigured,
		activeTab,
		loadingFiles,
		browserEntries,
		canGoUp,
		selectedPath,
		onGoUp,
		onEntryClick,
		onEntryActivate,
		onToggleFileSelected,
	} = props;

	return (
		<div className={browserContainerClass}>
			{!cepBrowser || emptyConfigured ? (
				<div className={browserEmptyAreaClass}>
					<div className={browserEmptyClass}>
						<span>
							{!cepBrowser
								? i18n.t("presets:catalogAdd.browser.cepNodeRequired")
								: activeTab === "presets"
									? i18n.t("presets:catalogAdd.browser.noPresetsFolder")
									: activeTab === "scripts"
										? i18n.t("presets:catalogAdd.browser.noScriptsFolder")
										: i18n.t("presets:catalogAdd.browser.noPluginsFolder")}
						</span>
					</div>
				</div>
			) : (
				<div className={browserListAreaClass}>
					<FileEntryList
						selectionMode="files"
						entries={browserEntries}
						loading={loadingFiles}
						canGoUp={canGoUp}
						onGoUp={() => void onGoUp()}
						onEntryClick={onEntryClick}
						onEntryActivate={onEntryActivate}
						isSelected={(p) => p === selectedPath.trim()}
						onToggleSelected={onToggleFileSelected}
						selectedSummary={{
							files: selectedPath.trim() ? 1 : 0,
							folders: 0,
						}}
						showSelectedSummary={Boolean(selectedPath.trim())}
						loadingLabel={i18n.t("widgets:folderDirectoryPicker.loading")}
						emptyLabel={i18n.t("presets:catalogAdd.browser.noFiles")}
						upLabel={i18n.t("widgets:folderDirectoryPicker.goUp")}
					/>
				</div>
			)}
		</div>
	);
}

export function PathDialog(): JSX.Element {
	const { close } = useDialogClose();
	const [roots, setRoots] = useState({
		presetRoot: "",
		scriptRoot: "",
		pluginRoot: "",
	});
	const [pathsReady, setPathsReady] = useState(false);
	const [activeTab, setActiveTab] = useState<PresetAddFolderType>("presets");
	const [currentPaths, setCurrentPaths] = useState<
		Record<PresetAddFolderType, string>
	>({
		presets: "",
		scripts: "",
		plugins: "",
		other: "",
	});

	const [name, setName] = useState("");
	const [nameManuallyEdited, setNameManuallyEdited] = useState(false);
	const [selectedPath, setSelectedPath] = useState("");
	const [rows, setRows] = useState<ArchiveListRow[]>([]);
	const [loadingFiles, setLoadingFiles] = useState(false);
	const [browserError, setBrowserError] = useState<string | null>(null);

	const [iconDraft, setIconDraft] = useState(() => createArchiveIconDraft());
	const [description, setDescription] = useState("");
	const [descriptionImage, setDescriptionImage] = useState("");

	const [busy, setBusy] = useState(false);
	const dialogMessageRef = useRef<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		void (async () => {
			const raw = await readSettings(window);
			if (cancelled) {
				return;
			}
			const parsed = parseRootPathsFromSettingsJson(raw ?? undefined);
			setRoots(parsed);
			const other = readUserHomeOrFallback();
			setCurrentPaths({
				presets: parsed.presetRoot,
				scripts: parsed.scriptRoot,
				plugins: parsed.pluginRoot,
				other: other,
			});
			setPathsReady(true);
		})();
		return () => {
			cancelled = true;
		};
	}, []);

	// Auto-fill the name from the selected path until the user manually
	// edits the name input. Every selectedPath change re-runs this so the
	// name follows whichever file is currently being authored.
	useEffect(() => {
		if (nameManuallyEdited) {
			return;
		}
		const fp = selectedPath.trim();
		if (!fp) {
			return;
		}
		setName(derivePresetNameFromFilePath(fp));
	}, [selectedPath, nameManuallyEdited]);

	const cepBrowser = canUseCepNodeFileBrowser(window);
	const currentPath = currentPaths[activeTab].trim();
	const rootPath = rootPathForTab(roots, activeTab);

	const isAtDriveRoot = useMemo(() => {
		if (activeTab !== "other") {
			return false;
		}
		const p = currentPaths.other.trim();
		if (!p || p === PRESET_ADD_DRIVES_PATH) {
			return false;
		}
		const n = normalizeFsPath(p);
		return /^[a-z]:[/\\]?$/.test(n) || n === "/";
	}, [activeTab, currentPaths.other]);

	const canGoUp = useMemo(() => {
		if (!currentPath) {
			return false;
		}
		if (currentPath === PRESET_ADD_DRIVES_PATH) {
			return false;
		}
		if (activeTab === "other") {
			return true;
		}
		if (!rootPath.trim()) {
			return false;
		}
		const nc = normalizeFsPath(currentPath);
		const nr = normalizeFsPath(rootPath);
		return nc !== nr && nc.length > nr.length;
	}, [activeTab, currentPath, rootPath]);

	useEffect(() => {
		if (!pathsReady || !cepBrowser) {
			setRows([]);
			setBrowserError(null);
			setLoadingFiles(false);
			return;
		}
		if (!currentPath) {
			setRows([]);
			setBrowserError(null);
			setLoadingFiles(false);
			return;
		}
		let cancelled = false;
		setLoadingFiles(true);
		setBrowserError(null);
		void loadArchiveRows(window, currentPath, activeTab).then(
			({ rows: nextRows, error }) => {
				if (cancelled) {
					return;
				}
				setRows(nextRows);
				setBrowserError(error);
				setLoadingFiles(false);
			},
		);
		return () => {
			cancelled = true;
		};
	}, [pathsReady, cepBrowser, activeTab, currentPath]);

	const [presetId] = useState(() => {
		const id = createLocalPresetCatalogId();
		assertOpaqueId(id);
		return id;
	});

	/** Non-persisted display label derived from name, not an ID. */
	const _previewLabel = useMemo(() => name.trim() || undefined, [name]);

	const resolvedIcon = useMemo(
		() => iconDraftToPresetIcon(iconDraft),
		[iconDraft],
	);

	const _previewPreset = useMemo((): Preset | null => {
		const fp = selectedPath.trim();
		if (!fp) {
			return null;
		}
		return createPresetFromFile({
			id: presetId,
			filePath: fp,
			title: name.trim() || undefined,
			description: description.trim() || undefined,
			descriptionImage: descriptionImage.trim() || undefined,
			...(resolvedIcon ? { icon: resolvedIcon } : {}),
		});
	}, [
		presetId,
		selectedPath,
		name,
		description,
		descriptionImage,
		resolvedIcon,
	]);

	const browseHint =
		selectedPath.trim() || currentPath || readUserHomeOrFallback();

	const pathFieldDisplay = selectedPath.trim() || currentPath;

	const handleGoUp = useCallback(async () => {
		if (activeTab === "other" && isAtDriveRoot) {
			setCurrentPaths((prev) => ({ ...prev, other: PRESET_ADD_DRIVES_PATH }));
			return;
		}
		const service = createCepNodeFileBrowserService({ win: window });
		const parent = service.getParentDirectory(currentPath);
		if (parent && parent !== currentPath) {
			setCurrentPaths((prev) => ({ ...prev, [activeTab]: parent }));
		}
	}, [activeTab, isAtDriveRoot, currentPath]);

	const navigateToDir = useCallback(
		(dirPath: string) => {
			setCurrentPaths((prev) => ({ ...prev, [activeTab]: dirPath }));
		},
		[activeTab],
	);

	const browserEntries = useMemo((): FileEntry[] => {
		return rows.map((r) => ({
			path: r.path,
			name: r.name,
			isDirectory: r.kind === "directory",
		}));
	}, [rows]);

	const handleBrowserEntryClick = useCallback(
		(entry: FileEntry) => {
			if (entry.isDirectory) {
				navigateToDir(entry.path);
				return;
			}
			setSelectedPath(entry.path);
		},
		[navigateToDir],
	);

	const handleBrowserEntryActivate = useCallback(
		(entry: FileEntry) => {
			if (entry.isDirectory) {
				navigateToDir(entry.path);
				return;
			}
			setSelectedPath(entry.path);
		},
		[navigateToDir],
	);

	const handleToggleFileSelected = useCallback((entryPath: string) => {
		setSelectedPath((prev) => (prev === entryPath ? "" : entryPath));
	}, []);

	const canAdd = Boolean(selectedPath.trim() && name.trim() && !busy);

	const handleFileDrop = useCallback((files: DroppedFile[]) => {
		if (files.length === 0) return;
		const first = files[0];
		if (first.isDirectory || files.length > 1) return;
		setSelectedPath(first.path);
	}, []);

	const handleAdd = useCallback(async () => {
		if (!canAdd) {
			return;
		}
		const fp = selectedPath.trim();
		setBusy(true);
		dialogMessageRef.current = null;

		let icon: ReturnType<typeof iconDraftToPresetIcon>;
		try {
			icon = iconDraftToPresetIcon(iconDraft);
		} catch (e) {
			dialogMessageRef.current = e instanceof Error ? e.message : String(e);
			setBusy(false);
			return;
		}
		const record = createPresetFromFile({
			id: presetId,
			filePath: fp,
			title: name.trim() || undefined,
			description: description.trim() || undefined,
			descriptionImage: descriptionImage.trim() || undefined,
			...(icon ? { icon } : {}),
		});
		if (!record) {
			dialogMessageRef.current = "Could not build preset record";
			setBusy(false);
			return;
		}
		tracePresetLifecycle({
			kind: "preset.save.requested",
			presetId,
			type: record.type,
			userFacingName: record.title,
			saveDir: "",
			fullPath: fp,
			entryPoint: "path-dialog",
		});
		try {
			// Issue #130 (Layer 3): the catalog-add PathDialog used to
			// persist the `Preset` record straight from the user-typed
			// path with no asset verification — turning it into a
			// ghost-record factory for any non-existent path the user
			// picked. Re-verify the asset on disk before upserting so
			// `Script file not found` on execute never traces back to
			// this surface. Throws `PresetAssetMissingError` (or an
			// unverifiable transport) and we surface the message via
			// `dialogMessageRef`, matching the existing error UX.
			await verifyAndUpsertPreset({
				win: window,
				presetId,
				record,
				filePath: fp,
				entryPoint: "path-dialog",
			});
			tracePresetLifecycle({
				kind: "preset.save.persist",
				presetId,
				type: record.type,
				filePath: fp,
				entryPoint: "path-dialog",
			});
			dialogMessageRef.current = `Saved: ${record.id}`;
			await notifyPanelsAfterPresetSave(window, {
				sourceSurfaceId: "dialog-preset-add",
				catalogRefIds: [record.id],
			});
			close();
		} catch (e) {
			const errMsg = e instanceof Error ? e.message : String(e);
			dialogMessageRef.current = errMsg;
			tracePresetLifecycle({
				kind: "preset.save.failed",
				presetId,
				stage: "verify",
				message: errMsg,
				entryPoint: "path-dialog",
			});
		} finally {
			// One reset for both outcomes. Clearing the flag on the success
			// path only is how a failed save leaves the dialog permanently
			// disabled with no way back short of closing it.
			setBusy(false);
		}
	}, [
		selectedPath,
		canAdd,
		name,
		description,
		descriptionImage,
		iconDraft,
		presetId,
		close,
	]);

	const emptyConfigured =
		activeTab !== "other" && !rootPath.trim() && pathsReady;

	const _footerMessage = dialogMessageRef.current;

	return (
		<DialogShell
			title={i18n.t("presets:catalogAdd.dialogTitle")}
			surfaceId="dialog-preset-add"
			contentClassName={dialogContentClass}
			footerClassName={dialogFooterClass}
			onFileDrop={handleFileDrop}
			footer={
				<PathDialogFooterActions
					close={close}
					busy={busy}
					canAdd={canAdd}
					handleAdd={handleAdd}
				/>
			}
		>
			<DialogBody>
				<div className={formColumnClass}>
					<PathDialogNameField
						name={name}
						onNameChange={(next) => {
							setName(next);
							setNameManuallyEdited(true);
						}}
					/>

					<PathDialogPathFieldRow
						value={pathFieldDisplay}
						onChange={setSelectedPath}
						browseHint={browseHint}
						placeholder={
							currentPath.trim()
								? i18n.t("presets:catalogAdd.pathPlaceholderCurrentFolder")
								: i18n.t("presets:catalogAdd.pathPlaceholderSelectFile")
						}
					/>

					<FolderTabs activeTab={activeTab} onTabChange={setActiveTab} />

					{browserError ? (
						<div className={errorClass}>
							<span>{browserError}</span>
						</div>
					) : null}

					<BrowserContent
						cepBrowser={cepBrowser}
						emptyConfigured={emptyConfigured}
						activeTab={activeTab}
						loadingFiles={loadingFiles}
						browserEntries={browserEntries}
						canGoUp={canGoUp}
						selectedPath={selectedPath}
						onGoUp={handleGoUp}
						onEntryClick={handleBrowserEntryClick}
						onEntryActivate={handleBrowserEntryActivate}
						onToggleFileSelected={handleToggleFileSelected}
					/>

					{/* Details (description + image) */}
					<ArchiveDetailsSection
						description={description}
						onDescriptionChange={setDescription}
						descriptionImage={descriptionImage}
						onDescriptionImageChange={setDescriptionImage}
						browseDir={browseHint}
					/>

					{/* Icon */}
					<PathDialogIconSection
						draft={iconDraft}
						onChange={setIconDraft}
						browseDir={browseHint}
					/>
				</div>
			</DialogBody>
		</DialogShell>
	);
}
