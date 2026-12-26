import type { JSX, ReactNode } from "react";
import { useEffect } from "react";
import { DebugDialogRoot } from "@/management/debug/console/ui/overlays/dialog-root";
import {
	type CepMenuPayload,
	registerCepJsonContextMenuSurface,
} from "@/management/dialog/popup/context-menu";
import {
	PRE_THEME_CODE_BG_COLOR,
	PRE_THEME_MUTED_COLOR,
} from "@/management/dialog/preThemeColors";
import { DeferredDialogBody } from "@/management/dialog/routing/lazy-body";
import { resolveFunctionDialog } from "@/management/dialog/routing/routes";
import { i18n } from "@/management/i18n/index";
import { PresetsDialog } from "@/management/preset/catalog-browser/ListDialog";
import { SettingsDialog } from "@/management/setting/dialog/preferences/Settings";
import { AddWidgetDialog } from "@/management/widget/dialogs/add-dialog";

export type RootProps = {
	surfaceId: string;
};

const UNKNOWN_DIALOG_OUTER_STYLE = {
	display: "flex",
	flexDirection: "column",
	alignItems: "center",
	justifyContent: "center",
	height: "100vh",
	padding: "2rem",
	textAlign: "center",
	fontFamily: "sans-serif",
} as const;

/** Fallback for unknown or unimplemented dialog surfaces */
function UnknownDialog({ surfaceId }: { surfaceId: string }): JSX.Element {
	useEffect(() => {
		const payload: CepMenuPayload = {
			menu: [
				{
					id: "ty.ctx.unknown-dialog.copy-surface-id",
					label: i18n.t("dialogs:unknownDialog.copySurfaceId", {
						defaultValue: "Copy surface id",
					}),
				},
				{ label: "---" },
				{
					id: "ty.ctx.unknown-dialog.close",
					label: i18n.t("dialogs:close", { defaultValue: "Close" }),
				},
			],
		};
		return registerCepJsonContextMenuSurface(surfaceId, {
			buildPayload: () => payload,
			onMenuSelect: (menuId) => {
				if (menuId === "ty.ctx.unknown-dialog.copy-surface-id") {
					void navigator.clipboard?.writeText?.(surfaceId);
				}
				if (menuId === "ty.ctx.unknown-dialog.close") {
					window.close();
				}
			},
		});
	}, [surfaceId]);

	if (process.env.NODE_ENV !== "production") {
		console.warn(
			`[DialogRoot] No body route for surfaceId: "${surfaceId}" — rendering fallback. Add a case to DialogRoot switch to eliminate this warning.`,
		);
	}
	return (
		<div style={UNKNOWN_DIALOG_OUTER_STYLE}>
			<h1 style={{ fontSize: "1.25rem", marginBottom: "0.5rem" }}>
				{i18n.t("dialogs:unknownDialog.title", {
					defaultValue: "Unknown Dialog Surface",
				})}
			</h1>
			<p style={{ color: PRE_THEME_MUTED_COLOR }}>
				{i18n.t("dialogs:unknownDialog.noBodyForSurfaceId", {
					defaultValue: "No dialog body found for surfaceId:",
				})}{" "}
				<code
					style={{
						background: PRE_THEME_CODE_BG_COLOR,
						padding: "0.125rem 0.375rem",
					}}
				>
					{surfaceId}
				</code>
			</p>
		</div>
	);
}

/**
 * Routes to the appropriate dialog body based on surfaceId.
 *
 * Surface routing:
 * - "dialog-presets" → PresetsDialog
 * - "dialog-preset-library" → management/online/catalog (via `routes`)
 * - "dialog-messages" → management/online/notification (via `routes`)
 * - "dialog-settings" → SettingsDialog
 * - "dialog-widget-selector" → AddWidgetDialog (management/widget)
 * - Unknown → UnknownDialog (visible error fallback)
 */
export function Root({ surfaceId }: RootProps): ReactNode {
	console.log("[DialogRoot] surfaceId:", surfaceId);
	switch (surfaceId) {
		case "debug-console":
			return <DebugDialogRoot surfaceId={surfaceId} />;
		case "dialog-presets":
			return <DeferredDialogBody body={() => <PresetsDialog />} />;
		case "dialog-settings":
			return <DeferredDialogBody body={() => <SettingsDialog />} />;
		case "dialog-widget-selector":
			return <DeferredDialogBody body={() => <AddWidgetDialog />} />;
		default: {
			// Surfaces registered in `routing/routes.tsx` (preset / notification / import flows)
			const fnDialog = resolveFunctionDialog(surfaceId);
			if (fnDialog) {
				return fnDialog();
			}
			return <UnknownDialog surfaceId={surfaceId} />;
		}
	}
}

export type DialogRootProps = RootProps;
export const DialogRoot = Root;
