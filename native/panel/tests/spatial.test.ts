import { afterEach, beforeEach, expect, test } from "bun:test";
import { readSpatial } from "../scripts/spatial";

function stream() {
	return {
		dimensionsSeparated: false,
		numKeys: 0,
		expression: "",
		expressionEnabled: false,
	};
}

class Visual {
	constructor(
		public id: number,
		public index: number,
	) {}
	hasVideo = true;
	selected = true;
	locked = false;
	nullLayer = false;
	adjustmentLayer = false;
	threeDLayer = false;
	parent: Visual | null = null;
	hasTrackMatte = false;
	isTrackMatte = false;
	autoOrient = 0;
	source = { pixelAspect: 1 };
	collapseTransformation = false;
	position = stream();
	anchorPoint = stream();
	scale = stream();
	rotation = stream();
	sourceRectAtTime = (time: number, extents: boolean) => {
		expect(time).toEqual(1.25);
		expect(extents).toBe(false);
		return { left: -4, top: -6, width: 180, height: 95 };
	};
}

class Composition {
	id = 6;
	time = 1.25;
	pixelAspect = 1;
	layers = [new Visual(9, 1), new Visual(7, 2)];
	get selectedLayers() {
		return this.layers.filter((layer) => layer.selected);
	}
	get numLayers() {
		return this.layers.length;
	}
	layer(index: number) {
		return this.layers[index - 1];
	}
}

const previous = Object.getOwnPropertyDescriptors(globalThis);
const host = {
	app: { project: { activeItem: new Composition() } },
	CompItem: Composition,
	AVLayer: Visual,
	AutoOrientType: { NO_AUTO_ORIENT: 0 },
};

function current() {
	return host.app.project.activeItem;
}

beforeEach(() => {
	host.app.project.activeItem = new Composition();
	Object.assign(globalThis, host);
});

afterEach(() => {
	for (const key of Object.keys(host)) {
		if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
		else Reflect.deleteProperty(globalThis, key);
	}
});

test("inspect source geometry at the playhead without changing order or transforms", () => {
	const before = JSON.stringify(current());
	for (const layer of current().layers) {
		Object.freeze(layer.position);
		Object.freeze(layer.anchorPoint);
		Object.freeze(layer.scale);
		Object.freeze(layer.rotation);
		Object.freeze(layer);
	}
	Object.freeze(current().layers);
	const snapshot = readSpatial(6, [7, 9]);
	expect(snapshot.reason).toBe("");
	expect(snapshot.time).toBe(1.25);
	expect(snapshot.rows).toEqual([
		{ id: 7, index: 1, left: -4, top: -6, width: 180, height: 95 },
		{ id: 9, index: 0, left: -4, top: -6, width: 180, height: 95 },
	]);
	expect(JSON.stringify(current())).toBe(before);
});

test("reject the entire selection when any transform has unresolved dependencies", () => {
	for (const change of [
		{ locked: true },
		{ nullLayer: true },
		{ adjustmentLayer: true },
		{ hasVideo: false },
		{ threeDLayer: true },
		{ parent: new Visual(19, 3) },
		{ hasTrackMatte: true },
		{ isTrackMatte: true },
		{ autoOrient: 1 },
		{ source: { pixelAspect: 0.9 } },
		{ collapseTransformation: true },
		{ position: { ...stream(), dimensionsSeparated: true } },
		{ scale: { ...stream(), expressionEnabled: true } },
		{ anchorPoint: { ...stream(), expression: "value" } },
		{ rotation: { ...stream(), numKeys: 1 } },
		{ sourceRectAtTime: () => ({ left: 0, top: 0, width: 0, height: 1 }) },
	]) {
		current().layers[1] = Object.assign(new Visual(7, 2), change);
		const result = readSpatial(6, [7, 9]);
		expect(result.rows).toEqual([]);
		expect(result.reason).toContain("Layer 2");
	}
});

test("children outside the selection, duplicate IDs, stale composition or selection stop inspection", () => {
	expect(readSpatial(6, [9, 9]).rows).toEqual([]);
	expect(readSpatial(6, [7]).rows).toEqual([]);
	expect(readSpatial(7, [7, 9]).rows).toEqual([]);
	const child = new Visual(19, 3);
	child.selected = false;
	child.parent = current().layer(1);
	current().layers.push(child);
	expect(readSpatial(6, [7, 9]).reason).toContain("child");
	child.parent = null;
	current().pixelAspect = 1.5;
	expect(readSpatial(6, [7, 9]).reason).toContain("square");
});
