// oxlint-disable no-var -- ExtendScript ES3 does not support let or const.
// v0.2 exposes the most recently used comp, not its item ID. Refuse
// ambiguous matches even if the layer order and names happen to agree.
export function layerIndices(
	compId: number,
	compName: string,
	width: number,
	height: number,
	ids: number[],
): number[] {
	var project = app.project;
	var viewer = app.activeViewer;
	var comp = project && project.activeItem;
	if (
		!viewer ||
		viewer.type !== ViewerType.VIEWER_COMPOSITION ||
		!(comp instanceof CompItem) ||
		comp.id !== compId ||
		comp.name !== compName ||
		comp.width !== width ||
		comp.height !== height
	)
		throw Error("Cannot confirm the composition viewer.");
	for (var i = 1; i <= project.numItems; i++) {
		var item = project.item(i);
		if (
			item instanceof CompItem &&
			item.id !== compId &&
			item.name === compName &&
			item.width === width &&
			item.height === height
		)
			throw Error("Cannot distinguish the active composition.");
	}
	var indices: number[] = [];
	for (var j = 0; j < ids.length; j++) {
		var layer = project.layerByID(ids[j]);
		if (
			!layer ||
			layer.id !== ids[j] ||
			layer.containingComp.id !== compId ||
			layer.index < 1 ||
			comp.layer(layer.index).id !== ids[j]
		)
			throw Error("Cannot identify a requested layer.");
		indices.push(layer.index - 1);
	}
	return indices;
}
