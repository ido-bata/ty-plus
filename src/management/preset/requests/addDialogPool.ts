/**
 * Multiple "Add preset" tool surfaces share one HTML bundle but need distinct
 * CEP Extension Ids so several modeless windows can exist at once.
 *
 * @see cep.config.ts panels `dialog-preset-add`, `dialog-preset-add-2`, …
 */

import { tyPlusExtensionId } from "@/management/ae/cep/bridge/extension-id";
import { claimParkedSurfaceExtensionId } from "@/management/ae/cep/transport";

/** Includes `dialog-preset-add` (slot 1) and `dialog-preset-add-2` … (manifest names). */
const PRESET_ADD_DIALOG_POOL_SIZE = 8 as const;

const BASE_EXTENSION_ID = tyPlusExtensionId("dialog-preset-add");

export const PRESET_ADD_TOOL_POOL_EXTENSION_IDS: readonly string[] = (() => {
	const ids: string[] = [BASE_EXTENSION_ID];
	for (let i = 2; i <= PRESET_ADD_DIALOG_POOL_SIZE; i += 1) {
		ids.push(`${BASE_EXTENSION_ID}-${i}`);
	}
	return ids;
})();

let nextPresetAddSlot = 0;

/**
 * Picks the extension id for the next preset tool open. When `win` is
 * given, a parked keep-alive pool surface (#918/#920) is claimed first —
 * reopening it avoids a CEP browser-process spawn entirely. Otherwise
 * falls back to round-robin across manifest slots so repeated opens get
 * new windows until the pool wraps.
 */
export function allocatePresetAddToolExtensionId(win?: Window): string {
	const pool = PRESET_ADD_TOOL_POOL_EXTENSION_IDS;
	if (win) {
		const parked = claimParkedSurfaceExtensionId(win, pool);
		if (parked) {
			return parked;
		}
	}
	const id = pool[nextPresetAddSlot % pool.length] ?? pool[0];
	nextPresetAddSlot += 1;
	return id;
}

export function isPresetAddPoolExtensionId(extensionId: string): boolean {
	return PRESET_ADD_TOOL_POOL_EXTENSION_IDS.includes(extensionId);
}
