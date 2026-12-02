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
