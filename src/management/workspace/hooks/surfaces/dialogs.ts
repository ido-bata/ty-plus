/**
 * Dialogs module — dialog orchestration, requests, handoffs, results.
 *
 * Wave 2 task: F8
 */

import { openCepDialogSurface } from "@/management/ae/cep/transport";
import type { ToolDialogKind } from "@/management/dialog/routing/ids";
import { planWorkspaceShellToolDialogOpen } from "@/management/dialog/workspaceShellToolOpen";
import { allocatePresetAddToolExtensionId } from "@/management/preset/requests/addDialogPool";
import { writePresetToolHandoff } from "@/management/preset/requests/toolHandoffFile";
import { openWorkspaceBackgroundPanelDialog } from "@/management/workspace/background/open-panel";

// ── Pure dialog param builders ─────────────────────────────────────────────────

/**
 * Builds open params for workspace shell tool dialogs from raw JSON string.
 */
const buildDialogOpenParams = (
	rawJson: string | undefined,
	panelId: string,
): Record<string, unknown> => {
	const base: Record<string, unknown> = { openerSurfaceId: panelId };
	if (!rawJson?.trim()) {
		return base;
	}
	try {
		const parsed = JSON.parse(rawJson) as unknown;
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return base;
		}
		const o = parsed as Record<string, unknown>;
		if (o.initialTab === "list" || o.initialTab === "create") {
			base.initialTab = o.initialTab;
		}
		if (
			typeof o.createTemplate === "string" &&
			/^[a-z][a-z0-9-]{0,31}$/i.test(o.createTemplate)
		) {
			base.createTemplate = o.createTemplate;
		}
		if (typeof o.initialCommand === "string" && o.initialCommand.trim()) {
			base.initialCommand = o.initialCommand.trim();
		}
	} catch {
		/* ignore */
	}
	return base;
};

// ── Dialog open request helpers ───────────────────────────────────────────────

/**
 * Opens a workspace shell tool dialog surface.
 */
export const requestOpenWorkspaceShellTool = (
	kind: ToolDialogKind,
	paramsRaw: string | null | undefined,
	panelId: string,
	isCep: boolean,
	win: Window,
): void => {
	const plan = planWorkspaceShellToolDialogOpen(kind, isCep);
	if (!plan) return;
	const openParams = buildDialogOpenParams(paramsRaw ?? undefined, panelId);
	openCepDialogSurface(win, {
		extensionId: plan.extensionId,
		params: { openerSurfaceId: panelId, ...openParams },
	});
};

/**
 * Opens the workspace background panel dialog.
 */
export const requestOpenBackgroundPanel = (
	panelId: string,
	isCep: boolean,
	win: Window,
	lastPersistenceManagedRoot: string | null | undefined,
): void => {
	if (!isCep) return;
	void openWorkspaceBackgroundPanelDialog(win, {
		panelId,
		layoutReadSupportRoot: lastPersistenceManagedRoot ?? undefined,
	});
};

/**
 * Opens a preset tool dialog surface (CEP only).
 * Writes handoff file for reliable cross-panel delivery via getArguments.
 */
export const openPresetToolSurface = async (
	win: Window,
	panelId: string,
	surfaceId: string,
	params?: Record<string, unknown>,
): Promise<void> => {
	const { getPresetToolDialogEntry } = await import(
		"@/management/preset/registry"
	);
	const entry = getPresetToolDialogEntry(surfaceId);
	if (!entry) return;
	const extensionId = allocatePresetAddToolExtensionId(win);
	const payload: Record<string, unknown> = {
		openerSurfaceId: panelId,
		...(params ?? {}),
		presetToolSurfaceId: surfaceId,
	};
	try {
		await writePresetToolHandoff(win, extensionId, payload);
	} catch {
		/* CEP Node / fs unavailable: skip handoff (delegate to bus / getArguments) */
	}
	openCepDialogSurface(win, {
		extensionId,
		params: payload,
	});
};

