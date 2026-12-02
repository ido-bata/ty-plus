import { Fragment, type ReactNode, useEffect, useState } from "react";

import type { CepContextValue } from "@/management/ae/cep/contexts/CepContext";
import { PanelRoot } from "@/management/ae/cep/entry/PanelRoot";
import {
	installModelessKeepAlive,
	setCepOpenParamsOverride,
} from "@/management/ae/cep/transport";
import { NotificationContainer } from "@/management/online/notification/Container";
import { ErrorBoundary } from "@/management/panel/ErrorBoundary";
import { resolveOpenerWorkspacePanelId } from "@/management/workspace/surface/opener-panel-id";

/**
 * Modeless dialog extension suffixes eligible for keep-alive (Issue #918).
 * These are the archive SidePanel dialogs — the highest open/close churn —
 * whose bodies fully re-initialise from `readCepOpenParams` on mount, so a
 * remount per open yields correct params without per-dialog changes.
 *
 * Excluded on purpose:
 * - `debug-console`: own boot path, opens with a log snapshot payload.
 * - `dialog-preset-add*` pool surfaces: `ToolHost` owns their lifecycle and
 *   handoff resolution.
 * - function/preset/import dialogs: params are complex; enable per-surface
 *   after real-host verification.
 */
const KEEP_ALIVE_DIALOG_SUFFIXES = [
	"dialog-settings",
	"dialog-presets",
	"dialog-preset-library",
	"dialog-messages",
	"dialog-widget-selector",
] as const;

/** Matches physical Extension Ids (`app.ty-plus[.dev].<suffix>`). */
export const isKeepAliveModelessExtensionId = (
	physicalExtensionId: string,
): boolean => {
	const id = physicalExtensionId.trim();
	return KEEP_ALIVE_DIALOG_SUFFIXES.some(
		(suffix) => id === suffix || id.endsWith(`.${suffix}`),
	);
};

type KeepAliveHostProps = {
	win: Window;
	extensionId: string;
	/** Resolved dialog surface id (e.g. `dialog-settings`). */
	surfaceId: string;
	context: Omit<CepContextValue, "openerWorkspacePanelId">;
	/** Dialog body; remounted (via `key`) on every keep-alive re-open. */
	renderDialog: () => ReactNode;
};

/**
 * Hosts a keep-alive modeless dialog. The surface stays mounted while
 * parked; each open delivered via the `surfaceOpen` bus bumps `openNonce`,
 * which remounts the dialog body so every `readCepOpenParams` consumer sees
 * this open's params, and recomputes `openerWorkspacePanelId` for the
 * `CepContext` value.
 */
export function ModelessKeepAliveHost({
	win,
	extensionId,
	surfaceId,
	context,
	renderDialog,
}: KeepAliveHostProps): ReactNode {
	const [openNonce, setOpenNonce] = useState(0);
	const [openerWorkspacePanelId, setOpenerWorkspacePanelId] = useState(() =>
		resolveOpenerWorkspacePanelId(win),
	);

	useEffect(
		() =>
			installModelessKeepAlive(win, {
				extensionId,
				resolveSurfaceId: () => surfaceId,
				onOpen: (params) => {
					setCepOpenParamsOverride(win, params);
					setOpenerWorkspacePanelId(resolveOpenerWorkspacePanelId(win));
					setOpenNonce((nonce) => nonce + 1);
				},
			}),
		[win, extensionId, surfaceId],
	);

	return (
		<PanelRoot
			value={{
				...context,
				openerWorkspacePanelId,
			}}
		>
			<ErrorBoundary name={surfaceId || "modeless"}>
				<Fragment key={openNonce}>{renderDialog()}</Fragment>
				<NotificationContainer />
			</ErrorBoundary>
		</PanelRoot>
	);
}
