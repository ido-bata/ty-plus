import { expect, test } from "bun:test";
import { layerIndices } from "../scripts/timeline";

test("identify selected layers after reorder without trusting the MRU composition", () => {
	class Composition {
		name = "Captions";
		width = 1920;
		height = 1080;
		constructor(public id: number) {}
		layer(n: number) {
			return layers[n - 1];
		}
	}
	const comp = new Composition(8);
	const other = new Composition(9);
	const layers = [10, 11, 12].map((id) => ({
		name: "Line",
		id,
		get index(): number {
			return layers.indexOf(this) + 1;
		},
		containingComp: comp,
	}));
	const project = {
		numItems: 1,
		activeItem: comp,
		item: (n: number) => (n === 1 ? comp : other),
		layerByID: (id: number) => layers.find((l) => l.id === id),
	};
	const host = {
		CompItem: Composition,
		ViewerType: { VIEWER_COMPOSITION: 1 },
		app: { activeViewer: { type: 1 }, project },
	};
	const previous = Object.getOwnPropertyDescriptors(globalThis);
	try {
		Object.assign(globalThis, host);
		const resolve = () => layerIndices(8, comp.name, 1920, 1080, [12, 10]);
		expect(resolve()).toEqual([2, 0]);
		layers.reverse();
		layers[0].name = "Renamed";
		expect(resolve()).toEqual([0, 2]);
		project.activeItem = other;
		expect(resolve).toThrow("viewer");
		project.activeItem = comp;
		project.numItems = 2;
		expect(resolve).toThrow("distinguish");
		other.name = "Another";
		layers[0].containingComp = other;
		expect(resolve).toThrow("layer");
		layers.shift();
		expect(resolve).toThrow("layer");
	} finally {
		for (const key of Object.keys(host)) {
			if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
