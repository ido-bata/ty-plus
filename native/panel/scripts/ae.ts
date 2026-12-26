// oxlint-disable no-var -- AEPIC targets ES3 ExtendScript, which has no block-scoped declarations.
// AEPIC 0.2 cannot expose stable layer IDs or distinguish the active viewer from MRU.
// Keep a project generation inside the script engine. Only plain IDs cross the bridge.
function projectGeneration(): string {
	var root = app.project.rootFolder;
	if (!root) throw Error("Cannot identify this project.");
	var previous = $.global.__tyPlusProject;
	if (!previous || previous.root !== root) {
		previous = {
			root: root,
			key: String(new Date().getTime()) + "-" + String(Math.random()),
		};
		$.global.__tyPlusProject = previous;
	}
	return previous.key;
}

function editingComp(): CompItem {
	var viewer = app.activeViewer;
	var item = app.project && app.project.activeItem;
	if (
		!viewer ||
		viewer.type !== ViewerType.VIEWER_COMPOSITION ||
		!(item instanceof CompItem)
	)
		throw Error("Open the target composition in a viewer.");
	return item;
}

export function selection(): {
	project: string;
	comp: number;
	layers: number[];
} {
	var comp = editingComp();
	var selected = comp.selectedLayers;
	var ids: number[] = [];
	for (var i = 0; i < selected.length; i++) {
		var id = selected[i].id;
		if (!(id > 0)) throw Error("Cannot identify a layer.");
		ids.push(id);
	}
	ids.sort((a, b) => a - b);
	return { project: projectGeneration(), comp: comp.id, layers: ids };
}

export function applyAnimation(
	path: string,
	project: string,
	compId: number,
	layers: number[],
): string {
	var target = selection();
	if (!target.layers.length) return "Select a layer and retry.";
	if (
		target.project !== project ||
		target.comp !== compId ||
		target.layers.length !== layers.length
	)
		return "Selection changed. Retry.";
	for (var i = 0; i < layers.length; i++) {
		if (target.layers[i] !== layers[i]) return "Selection changed. Retry.";
	}
	var file = new File(path);
	if (!file.exists) return "Restore the missing preset and retry.";
	var comp = editingComp();
	app.beginUndoGroup("Ty Plus Animation");
	try {
		comp.selectedLayers[0].applyPreset(file);
		return "Preset applied. Check the result in AE.";
	} catch (error) {
		throw Error("Check for partial changes before retrying. " + String(error));
	} finally {
		app.endUndoGroup();
	}
}
