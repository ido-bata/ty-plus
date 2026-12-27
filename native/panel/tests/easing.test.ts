import { afterEach, beforeEach, expect, test } from "bun:test";
import { applyEasing, readEasing } from "../scripts/easing";

class Ease {
	constructor(
		public speed: number,
		public influence = 100 / 3,
	) {}
}
class Stream {
	matchName = "ADBE Opacity";
	propertyDepth = 2;
	propertyIndex = 4;
	propertyGroup = () => ({
		matchName: "ADBE Transform Group",
		propertyType: "named",
	});
	propertyValueType = "one";
	selectedKeys = [3, 2];
	expression = "";
	isSpatial = false;
	isSeparationFollower = false;
	keyTemporalContinuous = () => false;
	keyTemporalAutoBezier = () => false;
	keyTime = (i: number) => (i === 2 ? 9 : 13);
	keyValue = (i: number) => (i === 2 ? 90 : 80);
	kinds: Record<number, string[]> = {
		2: ["linear", "bezier"],
		3: ["bezier", "bezier"],
	};
	sides: Record<number, Ease[]> = {
		2: [new Ease(15), new Ease(0)],
		3: [new Ease(0), new Ease(-12, 46)],
	};
	keyInTemporalEase = (i: number) => [this.sides[i][0]];
	keyOutTemporalEase = (i: number) => [this.sides[i][1]];
	keyInInterpolationType = (i: number) => this.kinds[i][0];
	keyOutInterpolationType = (i: number) => this.kinds[i][1];
	isInterpolationTypeValid = (kind: string) =>
		kind === "linear" || kind === "bezier";
	writes: number[] = [];
	setTemporalEaseAtKey(i: number, left: Ease[], right: Ease[]) {
		this.writes.push(i);
		this.sides[i] = [left[0], right[0]];
		this.kinds[i] = ["bezier", "bezier"];
	}
	setInterpolationTypeAtKey(i: number, left: string, right: string) {
		this.kinds[i] = [left, right];
	}
	valueAtTime(time: number, pre: boolean) {
		expect(pre).toBe(true);
		const t = (time - 9) / 4;
		const u = 1 - t;
		// Independent Hermite evaluation for the one-third handles in this fixture.
		return (
			90 -
			10 * t * t * (3 - 2 * t) +
			4 * t * u * (u * this.sides[2][1].speed - t * this.sides[3][0].speed)
		);
	}
}
class Composition {
	id = 7;
	selectedLayers = [
		{ id: 31, name: "Copy", locked: false, selectedProperties: [new Stream()] },
	];
}
const previous = Object.getOwnPropertyDescriptors(globalThis);
const host = {
	app: { project: { activeItem: new Composition() } },
	CompItem: Composition,
	Property: Stream,
	PropertyValueType: { OneD: "one" },
	PropertyType: { INDEXED_GROUP: "indexed" },
	KeyframeInterpolationType: {
		LINEAR: "linear",
		BEZIER: "bezier",
		HOLD: "hold",
	},
	KeyframeEase: Ease,
};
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
const layer = () => host.app.project.activeItem.selectedLayers[0];
const stream = () => layer().selectedProperties[0];
const read = () => readEasing(7, 31);
const transfer = (before: NonNullable<ReturnType<typeof read>["segment"]>) =>
	applyEasing(
		7,
		31,
		before,
		{ kind: "bezier", speed: -1.5, influence: 100 / 3 },
		{ kind: "bezier", speed: -0.75, influence: 100 / 3 },
		[0.2265625, 0.5375, 0.8296875],
	);

test("reading and cancelling preserve selected keys, values, interpolation and undo", () => {
	const original = JSON.stringify(stream());
	expect(read().segment?.samples).toEqual([88.4375, 85, 81.5625]);
	expect(JSON.stringify(stream())).toBe(original);
});
test("capture never changes separation, key times, values or the selection", () => {
	const property = stream();
	let writes = 0;
	const reject = () => {
		writes++;
		throw Error("Unexpected change while reading");
	};
	Object.defineProperty(property, "dimensionsSeparated", {
		get: () => false,
		set: reject,
	});
	Object.assign(property, {
		setSelectedAtKey: reject,
		setValueAtKey: reject,
		setValueAtTime: reject,
		removeKey: reject,
		setTemporalEaseAtKey: reject,
		setInterpolationTypeAtKey: reject,
	});
	Object.freeze(property.selectedKeys);
	Object.freeze(property);
	Object.freeze(layer().selectedProperties);
	Object.freeze(layer());
	Object.freeze(host.app.project.activeItem.selectedLayers);
	const expected = read().segment;
	expect(expected?.first).toMatchObject({ index: 2, time: 9, value: 90 });
	expect(expected?.last).toMatchObject({ index: 3, time: 13, value: 80 });
	expect(read().segment).toEqual(expected);
	expect(property.selectedKeys).toEqual([3, 2]);
	expect(writes).toBe(0);
});
test("reject missing, disjoint and ambiguous selections without opening a larger interval", () => {
	for (const keys of [[], [2], [2, 4], [1, 2, 3]]) {
		stream().selectedKeys = keys;
		expect(read().segment).toBeNull();
	}
	stream().selectedKeys = [2, 3];
	layer().selectedProperties.push(new Stream());
	expect(read().segment).toBeNull();
	layer().selectedProperties.pop();
	host.app.project.activeItem.selectedLayers.push({ ...layer(), id: 32 });
	expect(read().segment).toBeNull();
	expect(stream().writes).toEqual([]);
});
test("do not approximate unsupported curves", () => {
	for (const change of [
		{ expression: "value" },
		{ isSpatial: true },
		{ isSeparationFollower: true },
		{ isSeparationLeader: true },
		{ keyTemporalContinuous: () => true },
		{ keyTemporalAutoBezier: () => true },
		{ keyValue: () => 10 },
		{ keyOutInterpolationType: () => "hold" },
		{
			propertyGroup: () => ({ propertyType: "indexed", matchName: "Effects" }),
		},
	]) {
		layer().selectedProperties = [Object.assign(new Stream(), change)];
		expect(read().segment).toBeNull();
		expect(read().reason.length).toBeGreaterThan(0);
		expect(stream().writes).toEqual([]);
	}
});
test("recheck layer ID, property, indices, times, values and both sides just before editing", () => {
	const before = read().segment!;
	layer().id = 33;
	expect(transfer(before).outcome).toBe("unchanged");
	layer().id = 31;
	for (const change of [
		{ matchName: "Rotation" },
		{ selectedKeys: [1, 2] },
		{ keyTime: (i: number) => i + 1 },
		{ keyValue: (i: number) => i },
		{ keyInTemporalEase: () => [new Ease(1)] },
	]) {
		layer().selectedProperties = [Object.assign(new Stream(), change)];
		expect(transfer(before).outcome).toBe("unchanged");
		expect(stream().writes).toEqual([]);
	}
});
test("decreasing interval keeps outer interpolation, times and values and checks three AE samples", () => {
	const before = read().segment!;
	expect(transfer(before).outcome).toBe("applied");
	const after = read().segment!;
	expect(after.first).toEqual({
		...before.first,
		outgoing: { ...before.first.outgoing, speed: -1.5 },
	});
	expect(after.last).toEqual({
		...before.last,
		incoming: { ...before.last.incoming, speed: -0.75 },
	});
	expect(after.samples).toEqual([87.734375, 84.625, 81.703125]);
	expect(stream().writes).toEqual([2, 3]);
});
test("an interrupted edit or an unexpected AE sample is never reported as success", () => {
	const before = read().segment!;
	stream().setInterpolationTypeAtKey = () => {
		throw Error("interrupted");
	};
	expect(transfer(before).outcome).toBe("partial");
	layer().selectedProperties = [new Stream()];
	const sample = stream().valueAtTime.bind(stream());
	stream().valueAtTime = (t, pre) =>
		sample(t, pre) + (stream().writes.length ? 0.01 : 0);
	expect(transfer(before).outcome).toBe("partial");
});
