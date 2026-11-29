/**
 * Autonomous CEP panel bring-up for E2E runs (Issue #836).
 *
 * The runner used to treat "a human opened a ty-plus panel" as an implicit
 * precondition. With `--ensure-panels` the harness owns that step instead:
 *
 * 1. Attach to the running After Effects through the ae-a8n in-AE
 *    dispatcher transport (`attachAeSession` with `menuCommands` granted).
 *    The dispatcher is installed by `ae-a8n dispatcher prepare` +
 *    `ae-a8n startup install`, which drops `a8n-dispatcher.jsx` into
 *    `<AE>/Scripts/Startup`; it self-activates on AE launch and heartbeats
 *    under `~/.ae-a8n/dispatcher` (Windows:
 *    `C:\Users\<user>\.ae-a8n\dispatcher`). This is the ONLY attach lane on
 *    Windows — the default script transport refuses attach-only there.
 * 2. Parse `CSXS/manifest.xml` for each panel's `<Menu>` label (the Window
 *    menu text AE registers for the extension — never hardcode it).
 * 3. Open the first missing panel via `ae.menuCommand(label).execute()`;
 *    open the rest via `__adobe_cep__.requestOpenExtension(extensionId)`
 *    evaluated over CDP on an already-live surface of the same bundle.
 * 4. Verify each surface by its `.debug` port↔extensionId mapping: a
 *    surface counts as live only when `listTargets(port)` returns a page
 *    target. A wrong-extension open binds a different port band and is
 *    thus detectable.
 *
 * Evidence (which surface opened via which mechanism) is written to
 * `panel-bringup.json` in the run's evidence dir.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { AfterEffects } from "@ido-bata/ae-a8n";
import { listTargets } from "./cdp";
import type { E2EContext } from "./ctx";
import {
	type LiveSurface,
	listLiveSurfaces,
	type SurfaceRef,
	waitForDebugPortFree,
} from "./surfaces";

/** CEF boot inside AE is slow; panel opens get a generous poll budget. */
const PANEL_OPEN_TIMEOUT_MS = 60_000;
const PANEL_OPEN_POLL_MS = 1_000;
/** requestOpenExtension retries while CEF spawns; give the bridge time. */
const REQUEST_OPEN_TIMEOUT_MS = 30_000;
/** A squatted `.debug` port must be released before the open is issued. */
const PORT_FREE_TIMEOUT_MS = 20_000;

export type PanelBringUpMechanism =
	| "already-live"
	| "menu-command"
	| "request-open-extension"
	| "failed";

export type PanelBringUpEntry = {
	extensionId: string;
	surfaceId: string;
	port: number;
	mechanism: PanelBringUpMechanism;
	/** Window-menu label used for the menuCommand open, when applicable. */
	menuLabel?: string;
	detail?: string;
};

export type PanelBringUpEvidence = {
	schema: "ty-plus.panel-bringup/1";
	capturedAt: string;
	entries: PanelBringUpEntry[];
	/** extensionIds still not live after bring-up (empty on success). */
	missing: string[];
};

const XML_ENTITIES: Record<string, string> = {
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&quot;": '"',
	"&apos;": "'",
};

const unescapeXml = (value: string): string =>
	value.replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_ENTITIES[m] ?? m);

const EXTENSION_BLOCK = /<Extension\s+Id="([^"]+)">([\s\S]*?)<\/Extension>/g;
const UI_TYPE = /<Type>([^<]+)<\/Type>/;
const MENU_LABEL = /<Menu>([\s\S]*?)<\/Menu>/;

/**
 * Map panel extensionIds to their Window-menu labels from a CEP
 * `CSXS/manifest.xml`. Only `<Type>Panel</Type>` dispatch blocks with a
 * non-empty `<Menu>` qualify — Modeless dialogs either have no menu entry or
 * an empty one, and panel-kind dialogs share the same `<Type>` but are not
 * in the panel list this harness drives.
 */
export const parsePanelMenuLabels = (
	manifestXml: string,
): Map<string, string> => {
	const labels = new Map<string, string>();
	for (const match of manifestXml.matchAll(EXTENSION_BLOCK)) {
		const extensionId = match[1];
		const block = match[2];
		if (!extensionId || !block) continue;
		const type = block.match(UI_TYPE)?.[1]?.trim();
		if (type !== "Panel") continue;
		const menu = block.match(MENU_LABEL)?.[1];
		if (menu === undefined) continue;
		const label = unescapeXml(menu).trim();
		if (label) labels.set(extensionId, label);
	}
	return labels;
};

/** Read the bundle's manifest; returns an empty map when absent/unreadable. */
export const readPanelMenuLabels = async (
	extensionDir: string,
): Promise<Map<string, string>> => {
	try {
		const xml = await readFile(
			path.join(extensionDir, "CSXS", "manifest.xml"),
			"utf8",
		);
		return parsePanelMenuLabels(xml);
	} catch {
		return new Map();
	}
};

/**
 * Predicate for "this `.debug` surface is a bundle panel that must be
 * live". The manifest (`<Type>Panel</Type>` + `<Menu>` label) is
 * authoritative: `.debug`-based `kind === "panel"` is only a substring
 * match and also catches e.g. `dialog-background-panel`, a Modeless
 * surface that must never be opened as a panel. When the manifest is
 * unreadable (empty map), fall back to kind + a `.dialog` exclusion.
 */
export const panelPredicate =
	(menuLabels: ReadonlyMap<string, string>) =>
	(s: SurfaceRef): boolean =>
		menuLabels.size > 0
			? menuLabels.has(s.extensionId)
			: s.kind === "panel" && !s.extensionId.includes(".dialog");

/** Panel-kind surfaces first (panel-1 ahead), then stable manifest order. */
const orderPanels = (panels: SurfaceRef[]): SurfaceRef[] =>
	[...panels].sort((a, b) => {
		const rank = (s: SurfaceRef) =>
			s.surfaceId === "panel-1" ? 0 : s.kind === "panel" ? 1 : 2;
		return rank(a) - rank(b);
	});

/** Wait until `surface.port` answers CDP with a page target. */
const waitForSurfaceLive = async (
	surface: SurfaceRef,
	timeoutMs = PANEL_OPEN_TIMEOUT_MS,
): Promise<LiveSurface | null> => {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const targets = await listTargets(surface.port);
			const target = targets.find(
				(t) => t.type === "page" && Boolean(t.webSocketDebuggerUrl),
			);
			if (target) return { ...surface, target };
		} catch {
			// engine still booting — port not answering yet
		}
		await new Promise((r) => setTimeout(r, PANEL_OPEN_POLL_MS));
	}
	return null;
};

/**
 * `__adobe_cep__.requestOpenExtension` evaluated inside an already-live
 * surface of the same bundle. The global appears asynchronously after panel
 * boot, so the expression waits for it in-page (bounded below the CDP
 * timeout, mirroring the CSInterface wait in `ctx.evalScript`).
 */
const requestOpenExtensionExpression = (extensionId: string): string =>
	`(async () => {
		const deadline = Date.now() + ${REQUEST_OPEN_TIMEOUT_MS};
		while (typeof window.__adobe_cep__ === "undefined" && Date.now() < deadline) {
			await new Promise((r) => setTimeout(r, 250));
		}
		const cep = window.__adobe_cep__;
		if (typeof cep?.requestOpenExtension !== "function") return "no-cep-bridge";
		cep.requestOpenExtension(${JSON.stringify(extensionId)}, "");
		return "sent";
	})()`;

const describeError = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/**
 * Open every panel-kind surface that is not live and return the evidence
 * record. Throws a precise error (naming extensionId/port) when panels
 * remain missing — the caller decides whether that fails the run.
 */
export const ensureLivePanels = async (
	ctx: E2EContext,
	ae: AfterEffects,
): Promise<PanelBringUpEvidence> => {
	const surfaces = await ctx.surfaces();
	const menuLabels = await readPanelMenuLabels(ctx.options.extensionDir);
	const isBundlePanel = panelPredicate(menuLabels);
	const panels = orderPanels(surfaces.filter(isBundlePanel));
	const live = await listLiveSurfaces(surfaces);
	const liveIds = new Set(live.map((s) => s.extensionId));
	const entries: PanelBringUpEntry[] = [];
	const missing = panels.filter((p) => !liveIds.has(p.extensionId));

	for (const panel of panels) {
		if (liveIds.has(panel.extensionId)) {
			entries.push({
				extensionId: panel.extensionId,
				surfaceId: panel.surfaceId,
				port: panel.port,
				mechanism: "already-live",
			});
		}
	}
	if (missing.length === 0) {
		const evidence: PanelBringUpEvidence = {
			schema: "ty-plus.panel-bringup/1",
			capturedAt: new Date().toISOString(),
			entries,
			missing: [],
		};
		await ctx.writeEvidence("panel-bringup.json", evidence);
		return evidence;
	}

	// Anchor for requestOpenExtension: prefer a live panel, fall back to any
	// live surface of the same bundle (dialogs qualify — same extension).
	let anchor: LiveSurface | null = live.find(isBundlePanel) ?? live[0] ?? null;
	let panelsLive = live.some(isBundlePanel);

	for (const panel of missing) {
		const entry: PanelBringUpEntry = {
			extensionId: panel.extensionId,
			surfaceId: panel.surfaceId,
			port: panel.port,
			mechanism: "failed",
		};
		entries.push(entry);
		try {
			// A lingering engine from a previous run can still hold the fixed
			// .debug port; the new engine would fail bind() and never come up.
			await waitForDebugPortFree(panel.port, PORT_FREE_TIMEOUT_MS);
			if (!panelsLive) {
				// First panel: menuCommand is the only reliable open — there is
				// no live panel surface to evaluate requestOpenExtension on.
				const label = menuLabels.get(panel.extensionId);
				if (!label) {
					entry.detail = `no <Menu> label for ${panel.extensionId} in CSXS/manifest.xml`;
					continue;
				}
				entry.mechanism = "menu-command";
				entry.menuLabel = label;
				const command = await ae.menuCommand(label);
				await command.execute({ timeoutMs: PANEL_OPEN_TIMEOUT_MS });
			} else {
				if (!anchor) {
					entry.detail = "no live surface to evaluate requestOpenExtension on";
					continue;
				}
				entry.mechanism = "request-open-extension";
				const result = await ctx.evalJs(
					anchor,
					requestOpenExtensionExpression(panel.extensionId),
					REQUEST_OPEN_TIMEOUT_MS + 15_000,
				);
				if (result !== "sent") {
					entry.detail = `requestOpenExtension returned ${JSON.stringify(result)}`;
					continue;
				}
			}
			const opened = await waitForSurfaceLive(panel);
			if (!opened) {
				entry.detail = `surface did not come live on port ${panel.port} within ${PANEL_OPEN_TIMEOUT_MS}ms`;
				continue;
			}
			liveIds.add(panel.extensionId);
			anchor = opened;
			panelsLive = true;
			entry.detail = "live";
		} catch (error) {
			entry.detail = describeError(error);
		}
	}

	const stillMissing = missing.filter((p) => !liveIds.has(p.extensionId));
	const evidence: PanelBringUpEvidence = {
		schema: "ty-plus.panel-bringup/1",
		capturedAt: new Date().toISOString(),
		entries,
		missing: stillMissing.map((p) => p.extensionId),
	};
	await ctx.writeEvidence("panel-bringup.json", evidence);
	if (stillMissing.length > 0) {
		const details = stillMissing
			.map((p) => `${p.extensionId} (port ${p.port})`)
			.join(", ");
		throw new Error(
			`--ensure-panels: surfaces still not live after bring-up: ${details}`,
		);
	}
	return evidence;
};
