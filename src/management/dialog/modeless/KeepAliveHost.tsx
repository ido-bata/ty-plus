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
