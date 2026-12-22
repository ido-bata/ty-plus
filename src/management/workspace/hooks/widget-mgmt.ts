/**
 * Widget management module — add, remove, placement, registry access.
 *
 * Wave 2 task: F8
 */

import type { WidgetType } from "@/function/widget/contract";
import type { Layout } from '@/management/workspace/layout/document/gridModel';
import { stripObsoleteLayouts as stripObsoleteLayoutsFn } from '@/management/workspace/layout/document/gridModel';
import { tileIdResolvesAsWidget as tileIdResolvesAsWidgetFn } from "@/management/workspace/placement/resolve";
import type { SurfaceState } from "@/management/workspace/core/state";
import { clipSelection } from '@/management/workspace/surface/tiles/records';

/**
 * Applies widget placements from a layout (undo/redo).
 * Returns the updated surface tiles, widget instance types, and selected indices.
 */
export const applyWidgets = (
	widgets: Layout[] | null,
	cur: SurfaceState,
): Pick<
	SurfaceState,
	"surfaceTiles" | "widgetInstanceTypes" | "selectedSurfaceIndices"
> | null => {
	if (!widgets) return null;
	const cleaned = stripObsoleteLayoutsFn(widgets);
	const preserved = cur.surfaceTiles.filter(
		(t) =>
			!t ||
			!tileIdResolvesAsWidgetFn(
				{ widgetInstanceTypes: cur.widgetInstanceTypes },
				t.id,
			),
	);
	const nextWidgetTiles = cleaned.map((w) => ({
		id: w.id,
		x: w.x,
		y: w.y,
		width: w.width,
		height: w.height,
	}));
	const nextWidgetTypes: Record<string, WidgetType> = {
		...cur.widgetInstanceTypes,
	};
	for (const w of cleaned) {
		// Snapshot restore passes `LayoutItem[]` (no `widgetType`) via a
		// `Layout[]` cast in `history.saveSnapshot`. In that case the
		// authoritative widget type lives in `cur.widgetInstanceTypes`
		// (reloaded from the widget records file), so we must not clobber
		// it with `undefined`.
		if (w.widgetType) {
			nextWidgetTypes[w.id] = w.widgetType as WidgetType;
		}
	}
	return {
		surfaceTiles: [...nextWidgetTiles, ...preserved],
		widgetInstanceTypes: nextWidgetTypes,
		selectedSurfaceIndices: clipSelection(
			cur.selectedSurfaceIndices,
			nextWidgetTiles.length + preserved.length,
		),
	};
};
