import {
	BrandMark,
	Button,
	heading1Class,
	mutedBodyTextClass,
} from "@ty-plus/ui";
import { type JSX, useCallback, useEffect } from "react";
import { Animation } from "@/function/onboarding/ui/Animation";
import { useCep } from "@/management/ae/cep/contexts/CepContext";
import { registerCepJsonContextMenuSurface } from "@/management/dialog/popup/context-menu";
import { useTranslation } from "@/management/i18n/Context";
import { i18n } from "@/management/i18n/index";
import { usePublicLink } from "@/management/online/public-link/useDocUrl";
import { css } from "@/styled-system/css";

declare global {
	interface Window {
		requestOpenTyPlusPanel?: (panelId: string) => void;
	}
}

const wrapperClass = css({
	position: "fixed",
	inset: 0,
	zIndex: "var(--ty-z-blocking)",
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	backgroundColor: "surface.dialog",
});

const innerClass = css({
	display: "grid",
	gridTemplateColumns: "minmax(0, 1fr)",
	gap: "4",
	width: "full",
	maxWidth: "var(--ty-shell-content-max-width)",
	paddingInline: "var(--ty-shell-pad-inline)",
});

const headerClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "2",
});

const animationSlotClass = css({
	width: "full",
	height: "28",
});

const buttonRowClass = css({
	display: "grid",
	gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
	gap: "2",
});

export function SetupRequired(): JSX.Element {
	const { t } = useTranslation("onboarding");
	const { panelSurfaceId } = useCep();
	const handleOpenPanelClick = useCallback(() => {
		window.requestOpenTyPlusPanel?.("panel-1");
	}, []);
	const handleRefreshClick = useCallback(() => {
		window.location.reload();
	}, []);

	const { open: openManual, url: manualUrl } = usePublicLink("user-manual");
	// The manual action is only live once a URL resolved — while the link is
	// loading, errored, or unresolved the button must read as unavailable
	// (disabled), not as an active action that silently no-ops on click.
	const manualDisabled = manualUrl === null || manualUrl === undefined;

	// Surface for the SetupRequired view provides a ty-plus-controlled right
	// click with the actions that matter in this state: open the manual
	// (when the public link resolved) and reload the panel to re-check init
	// state. The rewrite itself is installed once in panel boot.tsx; this
	// effect only registers the per-surface payload, matching the modeless
	// dialog pattern in src/management/dialog/modeless/boot.tsx.
	useEffect(() => {
		return registerCepJsonContextMenuSurface(panelSurfaceId, {
			buildPayload: () => ({
				menu: [
					{
						id: "ty.ctx.setup-required.open-manual",
						label: i18n.t("onboarding:actions.openManual"),
						enabled: manualUrl !== null && manualUrl !== undefined,
					},
					{
						id: "ty.ctx.setup-required.refresh",
						label: i18n.t("shared:actions.refresh"),
					},
				],
			}),
			onMenuSelect: (menuId) => {
				if (menuId === "ty.ctx.setup-required.open-manual") {
					openManual();
				} else if (menuId === "ty.ctx.setup-required.refresh") {
					handleRefreshClick();
				}
			},
		});
	}, [panelSurfaceId, openManual, manualUrl, handleRefreshClick]);

	return (
		<div className={wrapperClass} data-testid="setup-required">
			<div className={innerClass}>
				<div className={headerClass}>
					<h2 className={heading1Class}>
						<span className={css({ display: "inline-block" })}>
							<BrandMark />
						</span>{" "}
						{t("secondaryPanel.title")}
					</h2>
					<p className={mutedBodyTextClass}>
						{t("secondaryPanel.description")}
					</p>
				</div>
				<div className={animationSlotClass}>
					<Animation variant="intro" />
				</div>
				<div className={buttonRowClass}>
					<Button
						type="button"
						variant="outline"
						uiSize="sm"
						fullWidth
						onClick={openManual}
						disabled={manualDisabled}
					>
						{manualUrl
							? t("secondaryPanel.userManual")
							: t("secondaryPanel.linkUnavailable")}
					</Button>
					<Button
						type="button"
						variant="outline"
						uiSize="sm"
						fullWidth
						onClick={handleOpenPanelClick}
					>
						{t("secondaryPanel.openMainPanel")}
					</Button>
				</div>
			</div>
		</div>
	);
}
