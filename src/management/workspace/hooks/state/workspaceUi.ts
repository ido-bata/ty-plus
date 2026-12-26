/**
 * Workspace state helpers and types.
 */

import type { WidgetType } from "@/function/widget/contract";
import { i18n } from "@/management/i18n/index";
import { registry } from "@/management/widget/registry";
import { buildPrimaryPanelWidgets } from "@/management/workspace/layout/document/default";
import type { LayoutRestoreNotice } from "@/management/workspace/layout/document/restore-plan";
import { logWorkspace } from "@/management/workspace/onboarding/flow-log";
import type { SurfaceState } from "@/management/workspace/core/state";
import type { Tile } from '@/management/workspace/surface/tiles/records';
import { clipSelection } from '@/management/workspace/surface/tiles/records';
import { widgetResolutionFromCatalogContext } from '@/management/workspace/surface/tiles/records';
import { layoutsFromSurface } from '@/management/workspace/surface/tiles/records';

import type { Snapshot } from "@/management/workspace/undo/history";

export type WorkspaceUi = {
	canUndo: boolean;
	canRedo: boolean;
	snapshots: Snapshot[];
	/**
	 * Non-null while the workspace layout could not be restored from disk
	 * (Issue #204). The panel must show it rather than present a silently
	 * empty grid, and persistence stays off until a retry clears it.
	 */
	layoutRestore: LayoutRestoreNotice | null;
};

;

/** After `surfaceTiles` is replaced, rebuild selection indices from preserved tile ids. */
export const remapSurfaceSelectionByPreservedTileIds = (
	prevTiles: readonly Tile[],
	nextTiles: readonly Tile[],
	prevSel: readonly number[],
): number[] => {
	const idSet = new Set(
		prevSel
			.map((i) => prevTiles[i]?.id)
			.filter((id): id is string => Boolean(id?.trim())),
	);
	const nextIdx: number[] = [];
	for (let i = 0; i < nextTiles.length; i++) {
		if (idSet.has(nextTiles[i].id)) nextIdx.push(i);
	}
	return clipSelection(nextIdx, nextTiles.length);
};

const AVAILABLE_PANEL_WIDGET_TYPES = new Set<string>(
	registry.widgets.flatMap((w) => (w.available ? [w.type] : [])),
);

export const ensurePrimaryPanelWidgets = (
	state: SurfaceState,
): SurfaceState => {
	// Only `panel-1` performs default auto-placement. Additional panels
	// (panel-2..5) stay empty until the user explicitly adds widgets, so
	// each panel reads/writes its own workspace JSON without inheriting
	// the primary panel's default widget set.
	if (state.panelId !== "panel-1") {
		return state;
	}
	const widgets = layoutsFromSurface(
		state.surfaceTiles,
		widgetResolutionFromCatalogContext(state),
	);
	const hasRenderable = widgets.some(
		(w) =>
			AVAILABLE_PANEL_WIDGET_TYPES.has(w.widgetType as WidgetType) &&
			registry.getConfig(w.widgetType as WidgetType)?.available === true,
	);
	if (hasRenderable) {
		return state;
	}
	// Issue #882: `layoutsFromSurface` only sees tiles whose id resolves in
	// `widgetInstanceTypes`. A transient desync — a layout reload racing an
	// in-flight persist, or records that do not know a just-written id yet —
	// makes live widget tiles unresolvable. Reseeding here would mint fresh
	// instance ids, orphan every undo snapshot generation and drop all
	// non-widget tiles. Only reseed when the surface carries no
	// widget-intent tiles at all (first run, or a genuinely preset/group
	// only panel); unresolvable widget tiles are kept so their types can
	// heal from the records file on the next restore.
	const resolution = widgetResolutionFromCatalogContext(state);
	const hasWidgetIntentTiles = state.surfaceTiles.some((t) => {
		const id = String(t.id ?? "").trim();
		if (!id) return false;
		return !resolution.presetIds.has(id) && !resolution.groupIds.has(id);
	});
	if (hasWidgetIntentTiles) {
		logWorkspace("ensurePrimaryPanelWidgets:skip-reseed-unresolvable-tiles", {
			panelId: state.panelId,
			tileCount: state.surfaceTiles.length,
		});
		return state;
	}
	logWorkspace("ensurePrimaryPanelWidgets:reset-default-widgets", {
		panelId: state.panelId,
		priorWidgetCount: widgets.length,
	});
	const seedWidgets = buildPrimaryPanelWidgets();
	return {
		...state,
		surfaceTiles: seedWidgets.map((w) => ({
			id: w.id,
			x: w.x,
			y: w.y,
			width: w.width,
			height: w.height,
		})),
		widgetInstanceTypes: Object.fromEntries(
			seedWidgets.map(
				(w: ReturnType<typeof buildPrimaryPanelWidgets>[number]) => [
					w.id,
					w.widgetType,
				],
			),
		) as Record<string, WidgetType>,
		statusMessage:
			state.statusMessage || i18n.t("workspace:statusMessages.layoutReset"),
	};
};
