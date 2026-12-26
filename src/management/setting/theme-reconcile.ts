import { createCepSurfaceTransport } from "@/management/ae/cep/transport";
import { applyCepShellTheme } from "@/management/panel/inject-styles";
import {
	loadCepShellThemeOverridesForWrite,
	saveCepShellThemeToCss,
} from "@/management/panel/theme/storage";
import { enqueueThemeWrite } from "@/management/panel/theme/write-queue";
import {
	GRID_THEME_TOKEN_KEYS,
	gridMetricsToThemeOverrides,
} from "@/management/setting/dialog/gridThemeSync";
import { coerceSettings } from "@/management/setting/models/settings";
import {
	themeOverridesFromUiSettings,
	UI_OWNED_THEME_KEYS,
} from "@/management/setting/uiThemeSync";
import { gridSettingsFromSettingsJson } from "@/management/workspace/grid-settings";
import { publishShellMessage } from "@/management/workspace/messaging/publishShellMessage";
import { readSettings } from "@/management/workspace/persistence/store";
import { SHELL_CHANNELS } from "@/management/workspace/surface/contract";

/**
 * Boot-time reconcile between `settings/app.json` and `styles/theme.css`
 * (Issue #112).
 *
 * `ui.*` and `workspace.grid` are written to app.json by the settings
 * dialog, but the runtime only consumes the theme.css projection. Writes
 * from older builds or failed theme writes leave the two stores diverged
 * forever because nothing re-projects on boot — the user's accent/grid
 * choice is silently ignored.
 *
 * This pass treats app.json as the authority for the keys it owns:
 *
 *   - `UI_OWNED_THEME_KEYS` are always rewritten from `settings.ui`
 *     (defaults remove the keys, matching `applyUiSettingsTheme`);
 *   - the three grid metric tokens are rewritten from
 *     `workspace.grid`, or removed when the section is absent/unusable so
 *     the shipped defaults apply;
 *   - every other theme.css key is preserved untouched.
 *
 * The write is idempotent: when the merged record already equals what is
 * on disk nothing is written and no `themeLive` is broadcast, so running
 * it on every panel-1 boot is cheap. Callers must gate to a single
 * surface (panel-1) — theme.css is shared and the write queue is
 * per-window.
 */

export type ThemeReconcilePlan = {
	/** ui-owned overrides derived from settings.ui (may be empty). */
	ui: Partial<Record<string, string>>;
	/** grid metric overrides, or null when workspace.grid is absent. */
	grid: Record<string, string> | null;
};

const GRID_TOKEN_KEYS = Object.values(GRID_THEME_TOKEN_KEYS);

/**
 * Pure projection: raw `settings/app.json` text → the theme override
 * delta this module owns. Returns `null` when the document cannot be
 * parsed at all (caller keeps the persisted theme untouched).
 */
export const themeReconcilePlanFromSettingsJson = (
	settingsJson: string | null | undefined,
): ThemeReconcilePlan | null => {
	if (!settingsJson?.trim()) {
		return null;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(settingsJson);
	} catch {
		return null;
	}
	const settings = coerceSettings(parsed);
	const grid = gridSettingsFromSettingsJson(settingsJson);
	return {
		ui: themeOverridesFromUiSettings(settings.ui),
		grid: grid ? gridMetricsToThemeOverrides(grid) : null,
	};
};

const sameOverrideRecord = (
	a: Record<string, string>,
	b: Record<string, string>,
): boolean => {
	const ak = Object.keys(a).sort();
	const bk = Object.keys(b).sort();
	if (ak.length !== bk.length) {
		return false;
	}
	return ak.every((k, i) => k === bk[i] && a[k] === b[bk[i]]);
};

export type ThemeReconcileResult = "skipped" | "written";

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});

/**
 * Boot callers run this wrapper instead of the bare reconcile (Issue
 * #713). The `theme.css` write lock gives each acquisition a bounded
 * wait; when several surfaces contend on a loaded host, a waiter can
 * exhaust that budget and the one-shot boot reconcile would skip the
 * app.json → theme.css projection permanently. The reconcile is
 * idempotent, so retrying is safe: each attempt gets a fresh
 * acquisition window after the contenders ahead of it drain, and the
 * delays keep the retries from stampeding the same evalScript queue.
 */
const BOOT_RECONCILE_MAX_ATTEMPTS = 5;
// Each attempt can itself burn ~20s waiting on the theme-write lock while
// the shared ExtendScript engine drains its post-reload backlog, so the
// delays below are on top of that — the horizon must cover a loaded host,
// not just a single slow round-trip.
const BOOT_RECONCILE_RETRY_DELAYS_MS: readonly number[] = [
	5_000, 15_000, 30_000, 60_000,
];

export const reconcileSettingsThemeOverridesWithRetry = async (
	win: Window,
	sourceSurfaceId: string,
	reconcile: typeof reconcileSettingsThemeOverrides = reconcileSettingsThemeOverrides,
): Promise<ThemeReconcileResult> => {
	let lastError: unknown;
	for (let attempt = 0; attempt < BOOT_RECONCILE_MAX_ATTEMPTS; attempt += 1) {
		const attemptStart = Date.now();
		try {
			const result = await reconcile(win, sourceSurfaceId);
			if (attempt > 0) {
				// i18n-exempt: internal diagnostic — not rendered as UI copy
				console.info(
					`[settings-theme] boot reconcile succeeded on attempt ${attempt + 1} after ${Date.now() - attemptStart}ms`,
				);
			}
			return result;
		} catch (error) {
			lastError = error;
			const delay = BOOT_RECONCILE_RETRY_DELAYS_MS[attempt];
			// i18n-exempt: internal diagnostic — not rendered as UI copy.
			// Per-attempt latency + error name make the ExtendScript
			// backlog measurable in the debug console instead of only
			// surfacing when the whole horizon is exhausted.
			console.warn(
				`[settings-theme] boot reconcile attempt ${attempt + 1}/${BOOT_RECONCILE_MAX_ATTEMPTS} failed after ${Date.now() - attemptStart}ms`,
				error,
			);
			if (delay === undefined) {
				break;
			}
			await sleep(delay);
		}
	}
	// i18n-exempt: rethrows the last reconcile error; callers log it.
	throw lastError;
};

/**
 * Re-reads app.json inside the write queue so the projection is built
 * from the freshest settings, then converges theme.css onto it.
 */
export const reconcileSettingsThemeOverrides = async (
	win: Window,
	sourceSurfaceId: string,
): Promise<ThemeReconcileResult> => {
	return enqueueThemeWrite(win, async () => {
		const plan = themeReconcilePlanFromSettingsJson(await readSettings(win));
		if (!plan) {
			return "skipped";
		}
		// Strict read: an unreadable theme.css must abort rather than be
		// treated as empty and erase persisted overrides.
		const disk = await loadCepShellThemeOverridesForWrite(win);
		const merged: Record<string, string> = { ...disk };
		for (const key of UI_OWNED_THEME_KEYS) {
			delete merged[key];
		}
		for (const key of GRID_TOKEN_KEYS) {
			delete merged[key];
		}
		Object.assign(merged, plan.ui);
		if (plan.grid) {
			Object.assign(merged, plan.grid);
		}
		if (sameOverrideRecord(merged, disk)) {
			return "skipped";
		}
		await saveCepShellThemeToCss(win, merged);
		applyCepShellTheme(win.document, { themeOverrides: merged });
		const transport = createCepSurfaceTransport(win);
		await publishShellMessage(transport, {
			channel: SHELL_CHANNELS.settings,
			kind: "publish",
			sourceSurfaceId,
			payload: {
				kind: "themeLive",
				sourceSurfaceId,
				at: new Date().toISOString(),
				overrides: merged,
				replace: true,
			},
		});
		return "written";
	});
};
