import { isIMEComposing, PathField } from "@ty-plus/ui";
import { FolderOpen } from "lucide-react";
import { type JSX, useCallback, useEffect, useRef, useState } from "react";
import { selectFolder } from "@/management/ae/cep/bridge/bolt";
import { useCep } from "@/management/ae/cep/contexts/CepContext";
import { createCepSurfaceTransport } from "@/management/ae/cep/transport";
import { i18n } from "@/management/i18n/index";
import { usePanelConfirm } from "@/management/preset/requests/panel-confirm";
import { useSettings } from "@/management/setting/context";
import {
	SettingsField,
	SettingsFieldLabel,
	SettingsGrid,
} from "@/management/setting/dialog/layout/SettingsGrid";
import type { Settings } from "@/management/setting/models/settings";
import { resolveInitAppRoot } from "@/management/setting/onboarding/init";
import {
	askDeleteSourceConfirm,
	askPathChangeConfirm,
	askSupportRootCopyConfirm,
	type PanelConfirmFn,
	type PanelNotifyFn,
	showSupportRootChangeCompleteAlert,
	showSupportRootCopyCompleteAlert,
} from "@/management/setting/persistence/locations/pathsChangeAlerts";
import {
	buildNextPaths,
	isSupportRootRelocation,
	type PathKey,
	pathValuesEqual,
} from "@/management/setting/persistence/locations/pathsChangeFlow";
import { persistSettingsPaths } from "@/management/setting/persistence/locations/persistSettingsPaths";
import { resolvePersistedSupportBrowseRoot } from "@/management/setting/persistence/locations/resolvePersistedPaths";
import { deleteSupportRootRelocationSource } from "@/management/setting/persistence/roots/deleteSupportRootSource";
import { relocateTyPlusSupportData } from "@/management/setting/persistence/roots/relocateSupportRoot";
import { publishShellMessage } from "@/management/workspace/messaging/publishShellMessage";
import { requestLayoutReload } from "@/management/workspace/onboarding/layoutReloadBridge";
import {
	type LayoutPayload,
	SHELL_CHANNELS,
} from "@/management/workspace/surface/contract";
import { normalizePathLike } from "@/shared/util/path";
import { css } from "@/styled-system/css";

const PATH_KEYS: readonly PathKey[] = [
	"supportRoot",
	"presetRoot",
	"scriptRoot",
	"pluginRoot",
] as const;

const PATH_LABELS: Record<PathKey, string> = {
	supportRoot: "Support Root",
	presetRoot: "Preset Root",
	scriptRoot: "Script Root",
	pluginRoot: "Plugin Root",
};

const errorMessageStyle = css({
	marginBottom: "2",
	fontSize: "shell-text-sm",
	color: "var(--color-status-error)",
});

const pathFieldClass = css({
	width: "full",
	minWidth: 0,
});

const requestWorkspaceLayoutReloadAfterSupportRootChange = async (
	win: Window,
	supportRoot: string,
): Promise<void> => {
	const trimmed = supportRoot.trim();
	if (!trimmed) return;
	requestLayoutReload({
		layoutReadSupportRoot: trimmed,
	});
	const payload: LayoutPayload = {
		kind: "reloadWorkspaceLayoutFromStorage",
		sourceSurfaceId: "settings",
		panelIds: ["panel-1", "panel-2", "panel-3", "panel-4", "panel-5"],
		layoutReadSupportRoot: trimmed,
	};
	await publishShellMessage(createCepSurfaceTransport(win), {
		channel: SHELL_CHANNELS.layout,
		kind: "publish",
		sourceSurfaceId: "settings",
		payload,
	});
};

async function resolveLocatorAppRootOrThrow(win: Window): Promise<string> {
	const locatorAppRoot = await resolveInitAppRoot(win);
	if (!locatorAppRoot) {
		throw new Error(i18n.t("settings:errors.aeAppRootUnresolved"));
	}
	return locatorAppRoot;
}

async function executePathChange({
	win,
	key,
	normalizedValue,
	previousValue,
	previousPaths,
	relocation,
	locatorAppRoot,
	commitInFlightRef,
	setPathError,
	setDraftPaths,
	setIsApplying,
	confirm,
	notify,
}: {
	win: Window;
	key: PathKey;
	normalizedValue: string;
	previousValue: string;
	previousPaths: Settings["core"]["paths"];
	relocation: boolean;
	locatorAppRoot: string | null;
	commitInFlightRef: { current: boolean };
	setPathError: (error: string | null) => void;
	setDraftPaths: (paths: Settings["core"]["paths"]) => void;
	setIsApplying: (applying: boolean) => void;
	confirm: PanelConfirmFn;
	notify: PanelNotifyFn;
}): Promise<boolean> {
	if (commitInFlightRef.current) return false;
	commitInFlightRef.current = true;
	setPathError(null);
	setIsApplying(true);
	try {
		const changeConfirm = await askPathChangeConfirm(
			confirm,
			PATH_LABELS[key],
			previousValue,
			normalizedValue,
			relocation,
		);
		if (changeConfirm !== "yes") {
			setDraftPaths(previousPaths);
			return false;
		}

		if (relocation) {
			const prevSupport =
				previousPaths.supportRoot.trim() ||
				(await resolvePersistedSupportBrowseRoot(win))?.trim() ||
				"";

			const copyConfirm = await askSupportRootCopyConfirm(confirm);
			if (copyConfirm === "cancel") {
				setDraftPaths(previousPaths);
				return false;
			}

			if (copyConfirm === "yes") {
				await relocateTyPlusSupportData(win, {
					fromSupportRoot: prevSupport,
					toSupportRoot: normalizedValue,
				});
				await showSupportRootCopyCompleteAlert(notify);

				const shouldDeleteSource =
					(await askDeleteSourceConfirm(confirm, prevSupport)) === "yes";
				if (shouldDeleteSource) {
					await deleteSupportRootRelocationSource(win, prevSupport);
				}
			}
		}

		await persistSettingsPaths(
			win,
			buildNextPaths(previousPaths, key, normalizedValue),
			{
				previousPaths,
				updateSupportRootLocator: relocation,
				locatorAppRoot,
			},
		);
		return true;
	} catch (error) {
		console.error("[PathsSection] Failed to apply path change:", error);
		const detail =
			error instanceof Error && error.message.trim()
				? error.message.trim()
				: "Failed to save paths.";
		setPathError(detail);
		setDraftPaths(previousPaths);
		return false;
	} finally {
		commitInFlightRef.current = false;
		setIsApplying(false);
	}
}

export function PathsSection(): JSX.Element {
	const { settings, updateSettings, refreshPathsFromDisk, isLoaded } =
		useSettings();
	const { isCep } = useCep();
	const [draftPaths, setDraftPaths] = useState(settings.core.paths);
	const [pathError, setPathError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const { confirm, dialog: confirmDialog } = usePanelConfirm();
	const notify = useCallback((message: string) => setNotice(message), []);
	const [isApplying, setIsApplying] = useState(false);
	const commitInFlightRef = useRef(false);

	useEffect(() => {
		setDraftPaths(settings.core.paths);
	}, [settings.core.paths]);

	useEffect(() => {
		if (!isLoaded) {
			return;
		}
		void refreshPathsFromDisk();
	}, [isLoaded, refreshPathsFromDisk]);

	const commitPathChange = useCallback(
		async (key: PathKey, rawValue: string) => {
			const nextValue = normalizePathLike(rawValue);
			const previousValue = settings.core.paths[key] ?? "";
			if (pathValuesEqual(previousValue, nextValue)) {
				setDraftPaths(settings.core.paths);
				return;
			}

			const nextPaths = buildNextPaths(settings.core.paths, key, nextValue);
			const relocation = isSupportRootRelocation(
				settings.core.paths,
				nextPaths,
			);

			let locatorAppRoot: string | null = null;
			if (key === "supportRoot") {
				locatorAppRoot = await resolveLocatorAppRootOrThrow(window);
			}

			const success = await executePathChange({
				win: window,
				confirm,
				notify,
				key,
				normalizedValue: nextValue,
				previousValue,
				previousPaths: settings.core.paths,
				relocation,
				locatorAppRoot,
				commitInFlightRef,
				setPathError,
				setDraftPaths,
				setIsApplying,
			});

			if (!success) return;

			updateSettings(
				{
					core: {
						...settings.core,
						paths: nextPaths,
					},
				},
				{ skipPathPersist: true },
			);
			setDraftPaths(nextPaths);

			if (relocation) {
				await requestWorkspaceLayoutReloadAfterSupportRootChange(
					window,
					nextPaths.supportRoot,
				);
				await showSupportRootChangeCompleteAlert(
					notify,
					nextPaths.supportRoot.trim(),
				);
			}
		},
		[settings.core, updateSettings, confirm, notify],
	);

	const handleDraftChange = useCallback((key: PathKey, value: string) => {
		setDraftPaths((current) => ({
			...current,
			[key]: value,
		}));
	}, []);

	const handleDraftCommit = useCallback(
		(key: PathKey) => {
			if (isApplying || commitInFlightRef.current) {
				return;
			}
			void commitPathChange(key, draftPaths[key] ?? "");
		},
		[commitPathChange, draftPaths, isApplying],
	);

	const browseFor = useCallback(
		(key: PathKey, title: string) => {
			if (!isCep || isApplying || commitInFlightRef.current) {
				return;
			}
			const current =
				draftPaths[key] ?? draftPaths.supportRoot ?? settings.core.paths[key];
			selectFolder(current || "", title, (picked) => {
				if (commitInFlightRef.current) {
					return;
				}
				const normalized = normalizePathLike(picked);
				if (pathValuesEqual(settings.core.paths[key], normalized)) {
					setDraftPaths(settings.core.paths);
					return;
				}
				void commitPathChange(key, normalized);
			});
		},
		[commitPathChange, draftPaths, isApplying, isCep, settings.core.paths],
	);

	return (
		<>
			{confirmDialog}
			{notice ? <p style={{ whiteSpace: "pre-line" }}>{notice}</p> : null}
			{pathError ? <p className={errorMessageStyle}>{pathError}</p> : null}
			<SettingsGrid>
				{PATH_KEYS.map((key) => {
					const value = draftPaths[key] ?? "";
					const required = key === "supportRoot";
					return (
						<SettingsField key={key} span={6}>
							<SettingsFieldLabel>{PATH_LABELS[key]}</SettingsFieldLabel>
							<PathField
								value={value}
								onChange={(next) => handleDraftChange(key, next)}
								inputProps={{
									onBlur: () => handleDraftCommit(key),
									onKeyDown: (event) => {
										if (isIMEComposing(event)) return;
										if (event.key === "Enter") {
											event.currentTarget.blur();
										}
									},
								}}
								placeholder={required ? undefined : "Optional"}
								browseAriaLabel={`Browse ${PATH_LABELS[key]}`}
								browseSlot={
									<FolderOpen size={16} strokeWidth={2} aria-hidden />
								}
								onBrowse={
									isCep ? () => browseFor(key, PATH_LABELS[key]) : undefined
								}
								disabled={isApplying}
								uiSize="sm"
								className={pathFieldClass}
							/>
						</SettingsField>
					);
				})}
			</SettingsGrid>
		</>
	);
}
