import { expect, test } from "bun:test";
import { applyAnimation } from "../scripts/ae";

test("recheck selection and file, apply once, close undo even after failure", () => {
	const calls: string[] = [];
	let exists = false;
	let fail = false;
	class Composition {
		selectedLayers: { applyPreset: () => void }[] = [];
	}
	const activeItem = new Composition();
	const host = {
		app: {
			project: { activeItem },
			beginUndoGroup: () => calls.push("begin"),
			endUndoGroup: () => calls.push("end"),
		},
		CompItem: Composition,
		File: class {
			exists = exists;
		},
	};
	const previous = Object.getOwnPropertyDescriptors(globalThis);
	try {
		Object.assign(globalThis, host);
		expect(applyAnimation("a.ffx")).toContain("Select");
		const layer = {
			applyPreset() {
				calls.push("apply");
				if (fail) throw Error("AE failure");
			},
		};
		activeItem.selectedLayers = [layer, { ...layer }];
		expect(applyAnimation("a.ffx")).toContain("missing");
		expect(calls).toEqual([]);
		exists = true;
		expect(applyAnimation("a.ffx")).toContain("applied");
		expect(calls).toEqual(["begin", "apply", "end"]);
		fail = true;
		expect(applyAnimation("a.ffx")).toContain("partial");
		expect(calls.slice(3)).toEqual(["begin", "apply", "end"]);
	} finally {
		for (const key of Object.keys(host)) {
			if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
