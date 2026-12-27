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

// Keep the host's subframe position and time base together, without rounding to frames.
function applicationPosition(comp: CompItem): string {
	var time = comp.time;
	var step = comp.frameDuration;
	var rate = comp.frameRate;
	if (!isFinite(time) || !(step > 0) || !(rate > 0) || !isFinite(step + rate))
		throw Error("Cannot verify composition time. Retry.");
	return [time, step, rate].join("/");
}

export function selection(): {
	project: string;
	comp: number;
	position: string;
	layers: number[];
	label: string;
	revision: string;
} {
	var comp = editingComp();
	var selected = comp.selectedLayers;
	var ids: number[] = [];
	// UI invalidation only. The host always resolves the actual values at commit.
	var rev = (app.project as Project & { revision?: number }).revision;
	var changes = [String(rev), String(comp.frameRate), String(comp.duration)];
	for (var i = 0; i < selected.length; i++) {
		var layer = selected[i];
		var id = layer.id;
		if (!(id > 0)) throw Error("Cannot identify a layer.");
		ids.push(id);
		changes.push(
			[
				id,
				layer.index,
				layer.inPoint,
				layer.outPoint,
				layer.locked,
				layer.stretch,
				layer.startTime,
			].join("/"),
		);
	}
	var properties = comp.selectedProperties || [];
	for (var j = 0; j < properties.length; j++) {
		var property = properties[j];
		if (property instanceof Property)
			changes.push(property.matchName + "/" + property.selectedKeys.join(","));
	}
	ids.sort((a, b) => a - b);
	return {
		project: projectGeneration(),
		comp: comp.id,
		position: applicationPosition(comp),
		layers: ids,
		label: comp.name || "",
		revision: changes.join("|"),
	};
}

export function applyAnimation(
	path: string,
	project: string,
	compId: number,
	layers: number[],
	position: string,
): string {
	var file = new File(path);
	if (!file.exists) return "Restore the missing preset and retry.";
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
	var comp = editingComp();
	if (target.position !== position || applicationPosition(comp) !== position)
		return "Composition time or frame rate changed. Review and retry.";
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
