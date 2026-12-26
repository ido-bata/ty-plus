import { Fragment, type ReactNode, useEffect, useState } from "react";

import type { CepContextValue } from "@/management/ae/cep/contexts/CepContext";
import { PanelRoot } from "@/management/ae/cep/entry/PanelRoot";
import {
	installModelessKeepAlive,
	setCepOpenParamsOverride,
} from "@/management/ae/cep/transport";
import { NotificationContainer } from "@/management/online/notification/Container";
import { ErrorBoundary } from "@/management/panel/boundaries/ErrorBoundary";
import { resolveOpenerWorkspacePanelId } from "@/management/workspace/surface/openerPanelId";

type KeepAliveHostProps = {
	win: Window;
	extensionId: string;
	/** Resolved dialog surface id (e.g. `dialog-settings`). */
	surfaceId: string;
	/**
	 * Issue #920: surfaces whose concrete surfaceId resolves after mount
	 * (preset-add pool slots) supply a live resolver instead of the static
	 * `surfaceId`, which stays empty for them.
	 */
	resolveSurfaceId?: () => string;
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
	resolveSurfaceId,
	context,
	renderDialog,
}: KeepAliveHostProps): ReactNode {
	const [openNonce, setOpenNonce] = useState(0);
	const [openerWorkspacePanelId, setOpenerWorkspacePanelId] = useState(() =>
		resolveOpenerWorkspacePanelId(win),
	);

	useEffect(() => {
		const resolveId = resolveSurfaceId ?? (() => surfaceId);
		return installModelessKeepAlive(win, {
			extensionId,
			resolveSurfaceId: resolveId,
			onOpen: (params) => {
				setCepOpenParamsOverride(win, params);
				setOpenerWorkspacePanelId(resolveOpenerWorkspacePanelId(win));
				setOpenNonce((nonce) => nonce + 1);
			},
		});
	}, [win, extensionId, surfaceId, resolveSurfaceId]);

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
