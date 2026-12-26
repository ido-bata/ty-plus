import { expect, test } from "bun:test";
import { motionStream } from "../scripts/motion";

test("only confirm the selected layer and verify both sides of each key", () => {
	const opacity = {
		propertyValueType: 1,
		canVaryOverTime: true,
		isInterpolationTypeValid: (type: number) => type === 1,
		expressionEnabled: false,
		expression: "",
		numKeys: 0,
		keyInInterpolationType: (index: number) => index,
		keyOutInterpolationType: () => 1,
	};
	const layer = { id: 8, selected: true, hasVideo: true, opacity };
	class Composition {
		id = 6;
		layer(index: number) {
			expect(index).toBe(3);
			return layer;
		}
	}
	const host = {
		app: { project: { activeItem: new Composition() } },
		CompItem: Composition,
		PropertyValueType: { OneD: 1 },
		KeyframeInterpolationType: { LINEAR: 1 },
	};
	const previous = Object.getOwnPropertyDescriptors(globalThis);
	try {
		Object.assign(globalThis, host);
		const read = () => motionStream(6, 8, 2);
		const initial = JSON.stringify(layer);
		expect(read()).toEqual({
			supported: true,
			expression: false,
			linear: false,
		});
		expect(JSON.stringify(layer)).toBe(initial);
		expect(motionStream(5, 8, 2)).toBeNull();
		expect(motionStream(6, 9, 2)).toBeNull();
		layer.selected = false;
		expect(read()).toBeNull();
		layer.selected = true;
		layer.hasVideo = false;
		expect(read()?.supported).toBe(false);
		layer.hasVideo = true;
		opacity.expressionEnabled = true;
		expect(read()?.expression).toBe(true);
		opacity.expressionEnabled = false;
		opacity.expression = "time";
		expect(read()?.expression).toBe(true);
		opacity.expression = "";
		opacity.numKeys = 2;
		expect(read()?.linear).toBe(false);
		opacity.keyInInterpolationType = () => 1;
		expect(read()?.linear).toBe(true);
		opacity.keyOutInterpolationType = () => 2;
		expect(read()?.linear).toBe(false);
		opacity.propertyValueType = 3;
		expect(read()?.supported).toBe(false);
		opacity.propertyValueType = 1;
		opacity.canVaryOverTime = false;
		expect(read()?.supported).toBe(false);
	} finally {
		for (const key of Object.keys(host)) {
			if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
			else Reflect.deleteProperty(globalThis, key);
		}
	}
});
