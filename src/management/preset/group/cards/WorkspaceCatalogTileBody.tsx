import { type JSX, memo } from "react";
import { GroupContainerCatalogTile } from "@/management/preset/group/cards/ContainerCatalogTile";
import { findGroupEntry } from "@/management/preset/group/state/entries";
import {
	catalogTileFrameClass,
	catalogTileSurfaceClass,
} from "@/management/preset/group/catalogTileSurface";
import { synthesizeGroupPresetForTile } from "@/management/preset/group/state/synthesize";
import { GridCatalogTile } from "@/management/preset/workspace/tiles/GridCatalogTile";
import { presetRecordForCatalogRef } from "@/management/workspace/placement/resolve";
import { usePanelState } from "@/management/workspace/state/PanelContext";
import type { CatalogTileBodyProps } from '@/management/workspace/surface/canvas/gridCatalogTileContext';
import { classifyFromCatalogs } from '@/management/workspace/surface/tiles/records';

/**
 * Preset/group-owned catalog chrome for workspace grid cells.
 * Workspace `Grid` only injects this renderer; it does not branch on groups.
 */
export const WorkspaceCatalogTileBody = memo(
	function WorkspaceCatalogTileBodyImpl(
		props: CatalogTileBodyProps,
	): JSX.Element {
		const state = usePanelState();
		const tileId = props.tileId.trim();
		const ctx = {
			widgetInstanceTypes: state.widgetInstanceTypes,
			groupCatalogEntries: state.groupCatalogEntries,
			presets: state.presets,
		};
		const role = classifyFromCatalogs(ctx, tileId);
		const groupEntry =
			role === "group"
				? findGroupEntry(state.groupCatalogEntries, tileId)
				: undefined;

		if (groupEntry) {
			const preset = synthesizeGroupPresetForTile(groupEntry);
			const label = groupEntry.title?.trim() || props.label || tileId;
			return <GroupContainerCatalogTile preset={preset} label={label} />;
		}

		const preset =
			props.preset ?? presetRecordForCatalogRef(state, tileId) ?? undefined;
		const label =
			props.label.trim() ||
			preset?.title?.trim() ||
			(tileId.length > 28 ? `${tileId.slice(0, 14)}…` : tileId) ||
			"Preset";

		// Issue #794: preset/unknown tiles used to render the bare glyph
		// with no surface of their own — on the dark canvas the tile
		// perimeter all but disappeared (the group branch already paints
		// the catalog keyline via `GroupContainerCatalogTile`). Give this
		// branch the same frame + keyline surface.
		return (
			<div className={catalogTileFrameClass}>
				<div className={catalogTileSurfaceClass}>
					<GridCatalogTile preset={preset} label={label} />
				</div>
			</div>
		);
	},
);
