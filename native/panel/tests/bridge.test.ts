import { expect, test } from "bun:test";
import { applyAnimation, selection } from "../scripts/ae";

test("capture stable IDs and reject retargeting before applyPreset", () => {
	const calls: string[] = [];
	let exists = false;
	let fail = false;
	function layer(id: number) {
		return {
			id,
			name: "caption",
			stretch: 100,
			startTime: 0,
			applyPreset() {
				calls.push("apply");
				if (fail) throw Error("AE failure");
			},
		};
	}
	class Composition {
		id = 7;
		selectedLayers: ReturnType<typeof layer>[] = [];
	}
	const activeItem = new Composition();
	const project = { rootFolder: {}, activeItem };
	const host = {
		$: { global: {} },
		app: {
			activeViewer: { type: 1 },
			project,
			beginUndoGroup: () => calls.push("begin"),
			endUndoGroup: () => calls.push("end"),
		},
		ViewerType: { VIEWER_COMPOSITION: 1 },
		CompItem: Composition,
		File: class {
			exists = exists;
		},
	};
	const previous = Object.getOwnPropertyDescriptors(globalThis);
	try {
		Object.assign(globalThis, host);
		activeItem.selectedLayers = [layer(95), layer(9)];
		const bound = selection();
		const [first] = activeItem.selectedLayers;
		first.stretch = 50;
		expect(selection().revision).not.toEqual(bound.revision);
		first.stretch = 100;
		first.startTime = 1;
		expect(selection().revision).not.toEqual(bound.revision);
		first.startTime = 0;
		expect(selection().revision).toEqual(bound.revision);
		const apply = () =>
			applyAnimation("a.ffx", bound.project, bound.comp, bound.layers);
		expect(bound.layers).toEqual([9, 95]);
		expect(apply()).toContain("missing");
		exists = true;
		activeItem.selectedLayers = [];
		expect(apply()).toContain("Select");
		activeItem.selectedLayers = [layer(9), layer(96)];
		expect(apply()).toContain("changed");
		activeItem.selectedLayers = [layer(9), layer(95)];
		activeItem.id++;
		expect(apply()).toContain("changed");
		activeItem.id--;
		host.app.activeViewer.type = 2;
		expect(apply).toThrow("viewer");
		host.app.activeViewer.type = 1;
		expect(calls).toEqual([]);
		expect(apply()).toContain("applied");
		expect(calls).toEqual(["begin", "apply", "end"]);
		fail = true;
		expect(apply).toThrow("partial");
		expect(calls.slice(3)).toEqual(["begin", "apply", "end"]);
		project.rootFolder = {};
		expect(apply()).toContain("changed");
		expect(calls).toHaveLength(6);
	} finally {
		for (const key of Object.keys(host)) {
			if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
