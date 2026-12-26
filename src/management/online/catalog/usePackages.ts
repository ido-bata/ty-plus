import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { i18n } from "@/management/i18n/index";
import {
	CatalogPackageError,
	type InstalledPackage,
	type PackageOperationFailure,
	type PackageUpdateStatus,
	type PresetSearchItem,
} from "@/management/online/contract";
import {
	checkCatalogPackageUpdates,
	installCatalogPackage,
	listInstalledPackages,
	uninstallCatalogPackage,
} from "@/management/online/packages";
import { usePanelConfirm } from "@/management/preset/requests/panel-confirm";
import { sanitizeOnlineErrorMessage } from "./sanitize-error";

/**
 * Issue #1014: catalog package install state + operations for the online
 * preset library. The Rust worker owns transport, verification and the
 * local record (`online.package.*`); this hook only keeps the UI-side
 * projection — which catalog rows are installed, whether an update is
 * available, and the last fail-soft message per row.
 *
 * Scope: catalog entries carrying the ADR-0009 publisher identity
 * (`creatorId`) are community-published packages and use
 * `online.package.*` — regardless of the declared content `type`.
 * Official Git-managed entries omit `creatorId` and distribute loose
 * asset files (a `.jsx` script, a legacy preset `.zip`, …), so they keep
 * the existing `online.download` preset flow.
 */

/** Host platform string mirrored from the worker (`SUPPORTED_HOST_PLATFORM`). */
const CATALOG_HOST_PLATFORM = "after-effects";

/**
 * Publisher slug shape, mirroring the wire contract's `contentId` pattern
 * (`catalog-entry.schema.json`). The worker rejects present-but-invalid
 * `creatorId` values at the wire boundary; this check keeps the routing
 * predicate fail-closed if a malformed value ever reaches the UI.
 */
const CREATOR_ID_PATTERN = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;

/**
 * True when the catalog row is an ADR-0009 community package. The v1
 * contract marks community-published entries with `creatorId` and omits
 * it on official Git-managed entries; every community entry distributes
 * a package archive, every official entry a loose file.
 */
export const isCatalogPackageEntry = (item: PresetSearchItem): boolean =>
	typeof item.creatorId === "string" && CREATOR_ID_PATTERN.test(item.creatorId);

/**
 * Platform-level compatibility for a catalog row. App-version bounds are
 * enforced inside the worker at install time (`incompatible_protocol` →
 * `CatalogPackageError` kind `incompatible`), so the UI only pre-filters
 * on the host platform declared by the catalog entry.
 */
export const isCatalogPackageCompatible = (item: PresetSearchItem): boolean =>
	(item.platforms ?? []).includes(CATALOG_HOST_PLATFORM);

/** Coarse install state shown on a catalog row. */
export type CatalogPackageState =
	| "not-installed"
	| "installed"
	| "update-available"
	| "incompatible"
	| "revoked"
	| "offline";

/** Per-row status handed to the catalog item actions. */
export type CatalogPackageStatus = {
	readonly state: CatalogPackageState;
	readonly installed?: InstalledPackage;
	readonly update?: PackageUpdateStatus;
	/** True while an install/update/uninstall IPC is in flight. */
	readonly busy: boolean;
	/** Last operation outcome for fail-soft inline display. */
	readonly message?: { readonly text: string; readonly tone: "error" | "ok" };
};

export type CatalogPackageController = {
	/** Status for one catalog row; safe to call for preset rows too. */
	statusFor: (item: PresetSearchItem) => CatalogPackageStatus;
	/** Install (or update to the latest published revision). */
	install: (item: PresetSearchItem) => Promise<void>;
	/** Uninstall after a user confirmation. */
	uninstall: (item: PresetSearchItem) => Promise<void>;
	/** In-panel confirmation surface for destructive package operations. */
	confirmDialog?: ReactNode;
	/** Re-read installed records and update statuses. */
	refresh: () => Promise<void>;
};

const EMPTY_STATUS: CatalogPackageStatus = {
	state: "not-installed",
	busy: false,
};

const messageOf = (error: unknown): string =>
	sanitizeOnlineErrorMessage(
		error instanceof Error ? error.message : String(error),
	);

/** i18n copy for each explicit `CatalogPackageError` failure kind. */
const failureMessageForKind = (kind: PackageOperationFailure): string => {
	switch (kind) {
		case "offline":
			return i18n.t("online:catalog.package.failedOffline");
		case "not-found":
			return i18n.t("online:catalog.package.failedNotFound");
		case "incompatible":
			return i18n.t("online:catalog.package.failedIncompatible");
		case "integrity":
			return i18n.t("online:catalog.package.failedIntegrity");
		case "invalid-package":
			return i18n.t("online:catalog.package.failedInvalidPackage");
		case "unsafe-archive":
			return i18n.t("online:catalog.package.failedUnsafeArchive");
		case "remote":
			return i18n.t("online:catalog.package.failedRemote");
		case "storage":
			return i18n.t("online:catalog.package.failedStorage");
		case "cancelled":
			return i18n.t("online:catalog.package.failedCancelled");
		default:
			return i18n.t("online:catalog.package.failedUnavailable");
	}
};

const failureMessage = (error: unknown): string => {
	if (error instanceof CatalogPackageError) {
		return failureMessageForKind(error.kind);
	}
	return i18n.t("online:catalog.package.failedGeneric", {
		message: messageOf(error),
	});
};

/**
 * Derive the row state from the catalog entry plus the local install
 * record and the latest update-check result. Precedence: host
 * incompatibility wins, then install/update facts, then offline.
 */
export const derivePackageState = (args: {
	compatible: boolean;
	installed?: InstalledPackage;
	update?: PackageUpdateStatus;
}): CatalogPackageState => {
	if (!args.compatible) return "incompatible";
	if (!args.installed) return "not-installed";
	switch (args.update?.state) {
		case "update_available":
			return "update-available";
		case "incompatible":
			return "incompatible";
		case "revoked":
			return "revoked";
		case "offline":
			return "offline";
		default:
			// up_to_date / error / unknown — installed is the honest state;
			// a failed update check must not hide the local record.
			return "installed";
	}
};

export const useCatalogPackages = (): CatalogPackageController => {
	const { confirm: confirmUninstall, dialog: confirmDialog } =
		usePanelConfirm();
	const [installed, setInstalled] = useState<
		ReadonlyMap<string, InstalledPackage>
	>(new Map());
	const [updates, setUpdates] = useState<
		ReadonlyMap<string, PackageUpdateStatus>
	>(new Map());
	const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
	const [messages, setMessages] = useState<
		ReadonlyMap<string, { text: string; tone: "error" | "ok" }>
	>(new Map());

	const refresh = useCallback(async () => {
		// Fail-soft: each read degrades independently. A missing runtime
		// gateway reports empty lists; a failed update check leaves the
		// installed badges intact without update hints.
		const [listResult, updateResult] = await Promise.allSettled([
			listInstalledPackages(),
			checkCatalogPackageUpdates(),
		]);
		if (listResult.status === "fulfilled") {
			setInstalled(
				new Map(listResult.value.items.map((item) => [item.contentId, item])),
			);
		}
		// A rejected read keeps the previous projection — stale badges beat
		// silently forgetting what is installed.
		if (updateResult.status === "fulfilled") {
			setUpdates(
				new Map(updateResult.value.items.map((item) => [item.contentId, item])),
			);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	const setBusy = useCallback((contentId: string, busy: boolean) => {
		setBusyIds((prev) => {
			const next = new Set(prev);
			if (busy) next.add(contentId);
			else next.delete(contentId);
			return next;
		});
	}, []);

	const setMessage = useCallback(
		(contentId: string, message?: { text: string; tone: "error" | "ok" }) => {
			setMessages((prev) => {
				const next = new Map(prev);
				if (message) next.set(contentId, message);
				else next.delete(contentId);
				return next;
			});
		},
		[],
	);

	const install = useCallback(
		async (item: PresetSearchItem) => {
			const contentId = item.presetId;
			if (busyIds.has(contentId) || !isCatalogPackageCompatible(item)) {
				return;
			}
			setBusy(contentId, true);
			setMessage(contentId, undefined);
			try {
				await installCatalogPackage({ contentId });
				setMessage(contentId, {
					text: i18n.t("online:catalog.package.installedNotice"),
					tone: "ok",
				});
			} catch (error) {
				setMessage(contentId, { text: failureMessage(error), tone: "error" });
			} finally {
				setBusy(contentId, false);
				await refresh();
			}
		},
		[busyIds, refresh, setBusy, setMessage],
	);

	const uninstall = useCallback(
		async (item: PresetSearchItem) => {
			const contentId = item.presetId;
			if (busyIds.has(contentId)) return;
			const confirmed = await confirmUninstall(
				i18n.t("online:catalog.package.uninstallConfirm", { title: item.name }),
				i18n.t("shared:buttons.delete"),
			);
			if (!confirmed) return;
			setBusy(contentId, true);
			setMessage(contentId, undefined);
			try {
				await uninstallCatalogPackage(contentId);
				setMessage(contentId, {
					text: i18n.t("online:catalog.package.uninstalledNotice"),
					tone: "ok",
				});
			} catch (error) {
				setMessage(contentId, { text: failureMessage(error), tone: "error" });
			} finally {
				setBusy(contentId, false);
				await refresh();
			}
		},
		[busyIds, confirmUninstall, refresh, setBusy, setMessage],
	);

	const statusFor = useCallback(
		(item: PresetSearchItem): CatalogPackageStatus => {
			if (!isCatalogPackageEntry(item)) return EMPTY_STATUS;
			const contentId = item.presetId;
			const record = installed.get(contentId);
			const update = updates.get(contentId);
			const message = messages.get(contentId);
			return {
				state: derivePackageState({
					compatible: isCatalogPackageCompatible(item),
					installed: record,
					update,
				}),
				...(record ? { installed: record } : {}),
				...(update ? { update } : {}),
				busy: busyIds.has(contentId),
				...(message ? { message } : {}),
			};
		},
		[installed, updates, busyIds, messages],
	);

	return useMemo(
		() => ({ statusFor, install, uninstall, refresh, confirmDialog }),
		[statusFor, install, uninstall, refresh, confirmDialog],
	);
};
