/**
 * Host (ExtendScript) confirm dialog for destructive preset/group operations.
 */

import { i18n } from "@/management/i18n/index";
import { createLogger } from "@/management/debug/logger";
import {
	CEP_INTERACTIVE_DIALOG_TIMEOUT_MS,
	cepEvalScriptAvailable,
	runCepEvalScript,
} from "@/management/storage/cep";

const deleteConfirmLog = createLogger("preset-execution");

const runInteractiveHostScript = (
	win: Window,
	script: string,
): Promise<string> =>
	runCepEvalScript(win, script, {
		timeoutMs: CEP_INTERACTIVE_DIALOG_TIMEOUT_MS,
	});

/**
 * Shows a native host confirm dialog (ExtendScript `confirm` in AE, fallback to `window.confirm`).
 * Returns true if the user confirmed the deletion.
 */
export const askHostDeleteConfirm = async (
	win: Window,
	presetTitle: string,
	isGroup: boolean,
): Promise<boolean> => {
	const title = presetTitle || i18n.t("presets:deleteConfirm.untitled");
	const message = i18n.t(
		isGroup ? "presets:deleteConfirm.group" : "presets:deleteConfirm.preset",
		{ title },
	);
	if (cepEvalScriptAvailable(win)) {
		const script = `(function () { return confirm(${JSON.stringify(message)}) ? 'yes' : 'no'; }());`;
		const raw = await runInteractiveHostScript(win, script);
		const result = raw.trim();
		// ExtendScript `confirm()` can resolve without showing the modal
		// (host auto-dismiss returns 'no', or evalScript surfaces an error
		// string). Log the raw result so silent cancels stay diagnosable.
		if (result !== "yes") {
			deleteConfirmLog.warn("host delete confirm resolved non-yes", {
				context: { result: result.slice(0, 200) },
			});
		}
		return result === "yes";
	}
	deleteConfirmLog.warn("host delete confirm fell back to window.confirm");
	return win.confirm(message);
};
