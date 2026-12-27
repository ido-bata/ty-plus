// oxlint-disable no-var -- The embedded ExtendScript runtime requires ES3.
// v0.2 exposes layer IN and duration but has no typed slide or trim setter.
interface LayerTiming {
	id: number;
	index: number;
	start: number;
	end: number;
	next: number;
	until: number;
}
function timingLayer(comp: CompItem, id: number, index: number): Layer | null {
	var layer = comp.layer(index + 1);
	if (
		!layer ||
		layer.id !== id ||
		!layer.selected ||
		layer.locked ||
		layer.stretch !== 100 ||
		!isFinite(layer.startTime)
	)
		return null;
	return layer;
}
function closeTiming(seconds: number, expected: number): boolean {
	return isFinite(seconds) && Math.abs(seconds - expected) < 0.0000001;
}

export function canAlignTime(
	compId: number,
	id: number,
	index: number,
): boolean {
	var comp = app.project && app.project.activeItem;
	if (!(comp instanceof CompItem) || comp.id !== compId) return false;
	return timingLayer(comp, id, index) !== null;
}

export function alignTime(
	compId: number,
	changes: LayerTiming[],
	trim: boolean,
): string {
	var comp = app.project && app.project.activeItem;
	if (
		!(comp instanceof CompItem) ||
		comp.id !== compId ||
		changes.length < 2 ||
		comp.selectedLayers.length !== changes.length
	)
		return "changed";
	var offsets: number[] = [];
	var ids: { [id: string]: boolean } = {};
	for (var i = 0; i < changes.length; i++) {
		var row = changes[i];
		var layer = timingLayer(comp, row.id, row.index);
		if (
			!layer ||
			ids[String(row.id)] ||
			!isFinite(row.next) ||
			!isFinite(row.until) ||
			row.next < 0 ||
			row.until > comp.duration + 0.0000001 ||
			row.until <= row.next ||
			!closeTiming(layer.inPoint, row.start) ||
			!closeTiming(layer.outPoint, row.end)
		)
			return "changed";
		if (
			trim
				? row.start !== row.next || row.until > row.end
				: !closeTiming(row.end - row.start, row.until - row.next)
		)
			return "changed";
		ids[String(row.id)] = true;
		offsets.push(layer.startTime + (row.next - row.start));
	}
	var written = 0;
	try {
		for (var j = 0; j < changes.length; j++) {
			var edit = changes[j];
			if (edit.start === edit.next && edit.end === edit.until) continue;
			var target = timingLayer(comp, edit.id, edit.index);
			if (
				!target ||
				!closeTiming(target.inPoint, edit.start) ||
				!closeTiming(target.outPoint, edit.end)
			)
				return written ? "partial" : "changed";
			if (trim) target.outPoint = edit.until;
			else target.startTime = offsets[j];
			written++;
		}
		for (var k = 0; k < changes.length; k++) {
			var expected = changes[k];
			var result = timingLayer(comp, expected.id, expected.index);
			if (
				!result ||
				!closeTiming(result.inPoint, expected.next) ||
				!closeTiming(result.outPoint, expected.until) ||
				!closeTiming(result.startTime, offsets[k])
			)
				return "unknown";
		}
	} catch {
		return written ? "partial" : "unknown";
	}
	return "applied";
}
