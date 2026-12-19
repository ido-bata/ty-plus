import { cx, Icon, IconButton } from "@ty-plus/ui";
import {
	Ban,
	LoaderCircle,
	PackagePlus,
	RefreshCw,
	Trash2,
} from "lucide-react";
import type { JSX } from "react";
import { i18n } from "@/management/i18n/index";
import type { PresetSearchItem } from "@/management/online/contract";
import { css } from "@/styled-system/css";
import {
	type CatalogPackageController,
	type CatalogPackageState,
	isCatalogPackageEntry,
} from "./use-catalog-packages";

/**
 * Issue #1014: install-state badge + install / one-click update /
 * uninstall controls for ADR-0009 catalog package rows (`script`,
 * `plugin`, `footage`). Preset rows keep the legacy
 * `DownloadProgressIconButton` path — callers render this component only
 * for package entries.
 */

const stateBadgeClass = css({
	display: "inline-block",
	paddingInline: "1.5",
	paddingBlock: "0.5",
	fontSize: "xs",
	lineHeight: "tight",
	borderRadius: "sm",
	backgroundColor: "surface.panel",
	color: "text.muted",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	whiteSpace: "nowrap",
	flexShrink: 0,
});

const stateBadgeWarningClass = css({
	color: "status.warning",
	borderColor: "status.warning",
});

const stateBadgeErrorClass = css({
	color: "status.error",
	borderColor: "status.error",
});

const actionsRowClass = css({
	display: "flex",
	alignItems: "center",
	gap: "0.5",
	flexShrink: 0,
});

const spinningClass = css({ animation: "spin" });

const statusNoteClass = css({
	fontSize: "xs",
	lineHeight: "tight",
});
const statusNoteErrorClass = css({ color: "status.error" });
const statusNoteOkClass = css({ color: "status.success" });

const STATE_LABEL_KEY: Record<
	Exclude<CatalogPackageState, "not-installed">,
	string
> = {
	installed: "online:catalog.package.stateInstalled",
	"update-available": "online:catalog.package.stateUpdateAvailable",
	incompatible: "online:catalog.package.stateIncompatible",
	revoked: "online:catalog.package.stateRevoked",
	offline: "online:catalog.package.stateOffline",
};

function stateBadgeClassFor(state: CatalogPackageState): string {
	if (state === "incompatible" || state === "revoked") {
		return cx(stateBadgeClass, stateBadgeErrorClass);
	}
	if (state === "update-available" || state === "offline") {
		return cx(stateBadgeClass, stateBadgeWarningClass);
	}
	return stateBadgeClass;
}

export function PackageStateBadge(props: {
	state: CatalogPackageState;
}): JSX.Element | null {
	const { state } = props;
	if (state === "not-installed") return null;
	return (
		<span className={stateBadgeClassFor(state)} data-package-state={state}>
			{i18n.t(STATE_LABEL_KEY[state])}
		</span>
	);
}

export function PackageActions(props: {
	item: PresetSearchItem;
	controller: CatalogPackageController;
	iconSize: number;
	className?: string;
}): JSX.Element | null {
	const { item, controller, iconSize, className } = props;
	if (!isCatalogPackageEntry(item)) return null;
	const status = controller.statusFor(item);
	const { state, busy } = status;

	return (
		<span className={cx(actionsRowClass, className ?? "")}>
			<PackageStateBadge state={state} />
			{busy ? (
				<IconButton
					size="sm"
					variant="ghost"
					title={i18n.t("online:catalog.package.actionWorking")}
					disabled
					className={className}
				>
					<Icon icon={LoaderCircle} size={iconSize} className={spinningClass} />
				</IconButton>
			) : state === "incompatible" ? (
				<IconButton
					size="sm"
					variant="ghost"
					title={i18n.t("online:catalog.package.stateIncompatible")}
					disabled
				>
					<Icon icon={Ban} size={iconSize} />
				</IconButton>
			) : (
				<>
					{state === "not-installed" ? (
						<IconButton
							size="sm"
							variant="ghost"
							title={i18n.t("online:catalog.package.actionInstall")}
							onClick={() => void controller.install(item)}
							className={className}
						>
							<Icon icon={PackagePlus} size={iconSize} />
						</IconButton>
					) : null}
					{state === "update-available" ? (
						<IconButton
							size="sm"
							variant="ghost"
							title={i18n.t("online:catalog.package.actionUpdate")}
							onClick={() => void controller.install(item)}
						>
							<Icon icon={RefreshCw} size={iconSize} />
						</IconButton>
					) : null}
					{state !== "not-installed" ? (
						<IconButton
							size="sm"
							variant="ghost"
							title={i18n.t("online:catalog.package.actionUninstall")}
							onClick={() => void controller.uninstall(item)}
						>
							<Icon icon={Trash2} size={iconSize} />
						</IconButton>
					) : null}
				</>
			)}
		</span>
	);
}

/**
 * Fail-soft outcome line for a package row (install/update/uninstall
 * result or the mapped offline / revoked / integrity / unsafe-archive
 * failure). Renders nothing when the row has no message.
 */
export function PackageStatusNote(props: {
	item: PresetSearchItem;
	controller: CatalogPackageController;
}): JSX.Element | null {
	const { item, controller } = props;
	if (!isCatalogPackageEntry(item)) return null;
	const message = controller.statusFor(item).message;
	if (!message) return null;
	return (
		<p
			className={cx(
				statusNoteClass,
				message.tone === "error" ? statusNoteErrorClass : statusNoteOkClass,
			)}
			data-package-message={item.presetId}
		>
			{message.text}
		</p>
	);
}
