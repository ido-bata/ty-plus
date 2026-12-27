// oxlint-disable no-var -- The embedded ExtendScript runtime requires ES3.
// aepic 0.2 reads and writes the transform streams. Only supplementary,
// read-only bounds and safety checks cross the scripting bridge.
interface SpatialRow {
	id: number;
	index: number;
	left: number;
	top: number;
	width: number;
	height: number;
}

interface SpatialRead {
	time: number;
	rows: SpatialRow[];
	reason: string;
}

function checkSpatialLayer(layer: AVLayer): string {
	if (!layer.hasVideo || layer.nullLayer || layer.adjustmentLayer)
		return "Choose a layer with visible source bounds.";
	if (layer.locked) return "Unlock the selected layer first.";
	if (layer.threeDLayer) return "Only 2D layers are supported.";
	if (layer.parent) return "Parented transforms are not supported.";
	if (layer.isTrackMatte || layer.hasTrackMatte)
		return "Track mattes can affect other layers.";
	if (layer.autoOrient !== AutoOrientType.NO_AUTO_ORIENT)
		return "Automatic orientation can change the layer rotation.";
	if (layer.source && layer.source.pixelAspect !== 1)
		return "Only square source pixels are supported.";
	if (layer.source && layer.collapseTransformation)
		return "Collapsed transforms can change the source bounds.";
	if (layer.position.dimensionsSeparated)
		return "Separated position dimensions must stay untouched.";
	var streams = [
		layer.position,
		layer.anchorPoint,
		layer.scale,
		layer.rotation,
	];
	for (var i = 0; i < streams.length; i++) {
		if (streams[i].numKeys !== 0)
			return "Animated transforms require keyframe editing.";
		if (streams[i].expressionEnabled || streams[i].expression !== "")
			return "A transform has an expression.";
	}
	return "";
}

export function readSpatial(composition: number, ids: number[]): SpatialRead {
	try {
		var comp = app.project && app.project.activeItem;
		if (!(comp instanceof CompItem) || comp.id !== composition)
			throw Error("Return to the selected composition.");
		var time = comp.time;
		if (!isFinite(time) || comp.pixelAspect !== 1)
			throw Error("Check the playhead and use a square-pixel composition.");
		var selected = comp.selectedLayers;
		if (!ids.length || selected.length !== ids.length)
			throw Error("Review the entire layer selection.");
		var rows: SpatialRow[] = [];
		var seen: { [id: string]: boolean } = {};
		for (var i = 0; i < selected.length; i++) {
			var layer = selected[i];
			var label = "Layer " + layer.index + " · ";
			if (!(layer instanceof AVLayer))
				throw Error(label + "Choose a visual 2D layer.");
			if (!layer.selected || seen[String(layer.id)])
				throw Error("Layer selection changed.");
			seen[String(layer.id)] = true;
			var problem = checkSpatialLayer(layer);
			if (problem) throw Error(label + problem);
			var rect = layer.sourceRectAtTime(time, false);
			if (
				!isFinite(rect.left) ||
				!isFinite(rect.top) ||
				!isFinite(rect.width) ||
				!isFinite(rect.height) ||
				rect.width <= 0 ||
				rect.height <= 0
			)
				throw Error(label + "Cannot verify source bounds.");
			rows.push({
				id: layer.id,
				index: layer.index - 1,
				left: rect.left,
				top: rect.top,
				width: rect.width,
				height: rect.height,
			});
		}
		rows.sort((a, b) => a.id - b.id);
		for (var j = 0; j < ids.length; j++) {
			if (rows[j].id !== ids[j]) throw Error("Layer selection changed.");
		}
		for (var n = 1; n <= comp.numLayers; n++) {
			var parent = comp.layer(n).parent;
			if (parent && seen[String(parent.id)])
				throw Error("Layer " + parent.index + " has dependent child layers.");
		}
		return { time: time, rows: rows, reason: "" };
	} catch (error) {
		return { time: 0, rows: [], reason: String(error) };
	}
}
