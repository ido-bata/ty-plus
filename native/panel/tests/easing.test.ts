import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	applyEasing,
	captureKeyframeValues,
	labelColorNames,
	pasteKeyframeValues,
	readEasing,
} from "../scripts/easing";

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
	numKeys = 3;
	keyVals: Record<number, number> = { 1: 50, 2: 90, 3: 80 };
	isSpatial = false;
	isSeparationFollower = false;
	keyTemporalContinuous = () => false;
	keyTemporalAutoBezier = () => false;
	keyTime = (i: number) => [0, 9, 13][i - 1] ?? 0;
	keyValue = (i: number) => this.keyVals[i] ?? 0;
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
	setValueAtKey(i: number, v: number | number[]) {
		this.writes.push(i);
		this.keyVals[i] = Array.isArray(v) ? v[0] : v;
	}
	labels: Record<number, number> = {};
	keyLabel(i: number) {
		return this.labels[i] ?? 0;
	}
	setLabelAtKey(i: number, color: number) {
		this.labels[i] = color;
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
// Two adjacent intervals sharing key 3: 90 -> 80 -> 60 over equal durations.
class Stream4 extends Stream {
	numKeys = 4;
	keyVals: Record<number, number> = { 1: 50, 2: 90, 3: 80, 4: 60 };
	keyTime = (i: number) => [5, 9, 13, 17][i - 1] ?? 0;
	selectedKeys = [4, 3, 2];
	kinds: Record<number, string[]> = {
		2: ["linear", "bezier"],
		3: ["bezier", "bezier"],
		4: ["bezier", "bezier"],
	};
	sides: Record<number, Ease[]> = {
		2: [new Ease(15), new Ease(0)],
		3: [new Ease(0), new Ease(-12, 46)],
		4: [new Ease(0), new Ease(-8, 50)],
	};
	valueAtTime(time: number, pre: boolean) {
		expect(pre).toBe(true);
		const first = time < 13;
		const t = (time - (first ? 9 : 13)) / 4;
		const u = 1 - t;
		const out = first ? this.sides[2][1] : this.sides[3][1];
		const inn = first ? this.sides[3][0] : this.sides[4][0];
		return (
			(first ? 90 : 80) +
			(first ? -10 : -20) * t * t * (3 - 2 * t) +
			4 * t * u * (u * out.speed - t * inn.speed)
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
	app: {
		project: { activeItem: new Composition() },
		preferences: {
			getPrefAsString: (_section: string, key: string) =>
				key === "Label Color 5" ? "Rose" : "",
		},
	},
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
	PREFType: { PREF_Type_MACHINE_INDEPENDENT: 8813 },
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
const transfer = (
	before: NonNullable<ReturnType<typeof read>["segments"]>[number],
	labelColor = 0,
) =>
	applyEasing(
		7,
		31,
		[before],
		[{ kind: "bezier", speed: -1.5, influence: 100 / 3 }],
		[{ kind: "bezier", speed: -0.75, influence: 100 / 3 }],
		[0.2265625, 0.5375, 0.8296875],
		labelColor,
	);

test("reading and cancelling preserve selected keys, values, interpolation and undo", () => {
	const original = JSON.stringify(stream());
	expect(read().segments[0]?.samples).toEqual([88.4375, 85, 81.5625]);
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
	const expected = read().segments[0];
	expect(expected?.first).toMatchObject({ index: 2, time: 9, value: 90 });
	expect(expected?.last).toMatchObject({ index: 3, time: 13, value: 80 });
	expect(read().segments).toEqual([expected]);
	expect(property.selectedKeys).toEqual([3, 2]);
	expect(writes).toBe(0);
});
test("reject missing, disjoint and ambiguous selections without opening a larger interval", () => {
	for (const keys of [[], [2], [2, 4], [1, 2, 3], [1, 3]]) {
		stream().selectedKeys = keys;
		expect(read().segments).toEqual([]);
	}
	stream().selectedKeys = [2, 3];
	layer().selectedProperties.push(new Stream());
	expect(read().segments).toEqual([]);
	layer().selectedProperties.pop();
	host.app.project.activeItem.selectedLayers.push({ ...layer(), id: 32 });
	expect(read().segments).toEqual([]);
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
		expect(read().segments).toEqual([]);
		expect(read().reason.length).toBeGreaterThan(0);
		expect(stream().writes).toEqual([]);
	}
});
test("recheck layer ID, property, indices, times, values and both sides just before editing", () => {
	const before = read().segments[0]!;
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
	const before = read().segments[0]!;
	expect(transfer(before).outcome).toBe("applied");
	const after = read().segments[0]!;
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
	const before = read().segments[0]!;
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
test("one curve applies to every adjacent interval with per-interval speeds", () => {
	layer().selectedProperties = [new Stream4()];
	const before = readEasing(7, 31);
	expect(before.segments).toHaveLength(2);
	expect(before.segments[0].first.index).toBe(2);
	expect(before.segments[0].last.index).toBe(3);
	expect(before.segments[1].first.index).toBe(3);
	expect(before.segments[1].last.index).toBe(4);
	const result = applyEasing(
		7,
		31,
		before.segments,
		[
			{ kind: "bezier", speed: -1.5, influence: 100 / 3 },
			{ kind: "bezier", speed: -3, influence: 100 / 3 },
		],
		[
			{ kind: "bezier", speed: -0.75, influence: 100 / 3 },
			{ kind: "bezier", speed: -1.5, influence: 100 / 3 },
		],
		[0.2265625, 0.5375, 0.8296875],
		5,
	);
	expect(result.outcome).toBe("applied");
	const property = layer().selectedProperties[0] as Stream4;
	expect(property.writes).toEqual([2, 3, 4]);
	expect(property.labels).toEqual({ 2: 5, 3: 5, 4: 5 });
	expect(property.sides[2][0].speed).toBe(15);
	expect(property.sides[4][1].speed).toBe(-8);
	const after = readEasing(7, 31);
	expect(after.segments[0].samples).toEqual([87.734375, 84.625, 81.703125]);
	expect(after.segments[1].samples).toEqual([75.46875, 69.25, 63.40625]);
});
test("a partial multi-interval write reports the changed count", () => {
	layer().selectedProperties = [new Stream4()];
	const before = readEasing(7, 31).segments;
	const property = layer().selectedProperties[0] as Stream4;
	const original = property.setTemporalEaseAtKey.bind(property);
	let calls = 0;
	property.setTemporalEaseAtKey = (i, left, right) => {
		calls++;
		if (calls === 3) throw Error("interrupted");
		original(i, left, right);
	};
	const result = applyEasing(
		7,
		31,
		before,
		[
			{ kind: "bezier", speed: -1.5, influence: 100 / 3 },
			{ kind: "bezier", speed: -3, influence: 100 / 3 },
		],
		[
			{ kind: "bezier", speed: -0.75, influence: 100 / 3 },
			{ kind: "bezier", speed: -1.5, influence: 100 / 3 },
		],
		[0.2265625, 0.5375, 0.8296875],
		0,
	);
	expect(result.outcome).toBe("partial");
});
test("capture reads every key value without writing", () => {
	expect(captureKeyframeValues(7, 31)).toEqual({
		stream: "ADBE Transform Group/ADBE Opacity",
		times: [0, 9, 13],
		values: [[50], [90], [80]],
		reason: "",
	});
	expect(stream().writes).toEqual([]);
	layer().selectedProperties.push(new Stream());
	expect(captureKeyframeValues(7, 31).reason.length).toBeGreaterThan(0);
});
test("paste refuses a different property on the same layer", () => {
	const before = captureKeyframeValues(7, 31);
	stream().matchName = "ADBE Rotation";
	expect(pasteKeyframeValues(7, 31, [[1]], before).outcome).toBe("unchanged");
	expect(stream().writes).toEqual([]);
});
test.each([
	[
		"time",
		(p: Stream) => {
			p.keyTime = (i) => [0, 10, 13][i - 1] ?? 0;
		},
	],
	[
		"value",
		(p: Stream) => {
			p.keyVals[3] = 81;
		},
	],
	[
		"count",
		(p: Stream) => {
			p.numKeys = 2;
		},
	],
] as const)("paste refuses a stale destination key %s", (_, change) => {
	const before = captureKeyframeValues(7, 31);
	change(stream());
	expect(pasteKeyframeValues(7, 31, [[1]], before).outcome).toBe("unchanged");
	expect(stream().writes).toEqual([]);
});
test("paste refuses a malformed destination snapshot", () => {
	const before = captureKeyframeValues(7, 31);
	expect(
		pasteKeyframeValues(7, 31, [[1]], { ...before, values: [[], [90], [80]] })
			.outcome,
	).toBe("unchanged");
	expect(stream().writes).toEqual([]);
});
test("paste writes leading key values and verifies the readback", () => {
	expect(
		pasteKeyframeValues(
			7,
			31,
			[[1], [2], [3], [4]],
			captureKeyframeValues(7, 31),
		),
	).toEqual({
		outcome: "applied",
		message: "Key values pasted. 3 keys verified.",
	});
	expect(stream().keyVals).toEqual({ 1: 1, 2: 2, 3: 3 });
	expect(stream().writes).toEqual([1, 2, 3]);
});
test("a short clipboard leaves later keys untouched and identical values report unchanged", () => {
	expect(
		pasteKeyframeValues(7, 31, [[7], [8]], captureKeyframeValues(7, 31)),
	).toMatchObject({
		outcome: "applied",
	});
	expect(stream().keyVals).toEqual({ 1: 7, 2: 8, 3: 80 });
	expect(
		pasteKeyframeValues(7, 31, [[7], [8], [80]], captureKeyframeValues(7, 31)),
	).toMatchObject({
		outcome: "unchanged",
	});
});
test("invalid input and ambiguous selections never reach setValueAtKey", () => {
	const before = captureKeyframeValues(7, 31);
	for (const bad of [[], [["x"]], [[Number.NaN]], [null], "x", [[1, "x"]]]) {
		expect(pasteKeyframeValues(7, 31, bad, before).outcome).toBe("unchanged");
	}
	expect(stream().writes).toEqual([]);
	layer().selectedProperties.push(new Stream());
	expect(pasteKeyframeValues(7, 31, [[1]], before).outcome).toBe("unchanged");
});
test("an interrupted or unverifiable paste is never reported as success", () => {
	const original = stream().setValueAtKey.bind(stream());
	let calls = 0;
	stream().setValueAtKey = (i, v) => {
		calls++;
		if (calls === 2) throw Error("interrupted");
		original(i, v);
	};
	expect(
		pasteKeyframeValues(7, 31, [[9], [8], [7]], captureKeyframeValues(7, 31)),
	).toMatchObject({
		outcome: "partial",
	});
	expect(stream().keyVals[1]).toBe(9);
	expect(stream().keyVals[3]).toBe(80);
	layer().selectedProperties = [new Stream()];
	stream().numKeys = 0;
	expect(
		pasteKeyframeValues(7, 31, [[1]], captureKeyframeValues(7, 31)),
	).toMatchObject({
		outcome: "unchanged",
	});
});
test("a write that throws before changing any key reports unchanged", () => {
	stream().setValueAtKey = () => {
		throw Error("write refused");
	};
	const before = captureKeyframeValues(7, 31);
	expect(pasteKeyframeValues(7, 31, [[1]], before).outcome).toBe("unchanged");
	expect(captureKeyframeValues(7, 31)).toEqual(before);
});
test("a paste that also touches the untouched suffix reports partial", () => {
	const original = stream().setValueAtKey.bind(stream());
	stream().setValueAtKey = (i, v) => {
		original(i, v);
		stream().keyVals[3] = 0;
	};
	expect(
		pasteKeyframeValues(7, 31, [[1]], captureKeyframeValues(7, 31)).outcome,
	).toBe("partial");
});
test("a paste that changes the destination key count reports unknown", () => {
	const original = stream().setValueAtKey.bind(stream());
	stream().setValueAtKey = (i, v) => {
		original(i, v);
		stream().numKeys = 2;
	};
	expect(
		pasteKeyframeValues(7, 31, [[1]], captureKeyframeValues(7, 31)).outcome,
	).toBe("unknown");
});
test("a label color marks every written key and zero leaves labels alone", () => {
	const before = read().segments[0]!;
	expect(transfer(before, 5).outcome).toBe("applied");
	expect(stream().labels).toEqual({ 2: 5, 3: 5 });
	stream().labels = {};
	expect(transfer(read().segments[0]!, 0).outcome).toBe("applied");
	expect(stream().labels).toEqual({});
});
test("ignored labels do not confirm a completed transfer", () => {
	const before = read().segments[0]!;
	stream().setLabelAtKey = () => {};
	expect(transfer(before, 5).outcome).toBe("partial");
});
test("invalid label indices are rejected before writing any key", () => {
	const before = read().segments[0]!;
	for (const color of [0.5, 17, Number.NaN, -1]) {
		expect(transfer(before, color).outcome).toBe("unchanged");
	}
	expect(stream().writes).toEqual([]);
	expect(stream().labels).toEqual({});
});
test("unreadable labels block the write only when a label is requested", () => {
	const before = read().segments[0]!;
	stream().keyLabel = () => {
		throw Error("Cannot read labels.");
	};
	expect(transfer(before, 5).outcome).toBe("unchanged");
	expect(stream().writes).toEqual([]);
	expect(stream().labels).toEqual({});
	expect(transfer(before, 0).outcome).toBe("applied");
});
test("unreadable labels after a write leave the result unknown", () => {
	const before = read().segments[0]!;
	const original = stream().keyLabel.bind(stream());
	stream().keyLabel = (i) => {
		if (stream().writes.length) throw Error("Cannot verify labels.");
		return original(i);
	};
	expect(transfer(before, 5).outcome).toBe("unknown");
	expect(stream().writes).toEqual([2, 3]);
});
test("a label change alone is not reported as unchanged", () => {
	const before = read().segments[0]!;
	stream().setTemporalEaseAtKey = () => {};
	stream().setInterpolationTypeAtKey = () => {};
	expect(transfer(before, 5).outcome).toBe("partial");
	expect(stream().labels).toEqual({ 2: 5, 3: 5 });
});
test("a different key value in readback leaves the result unknown", () => {
	const before = read().segments[0]!;
	const original = stream().setLabelAtKey.bind(stream());
	stream().setLabelAtKey = (i, color) => {
		original(i, color);
		stream().keyVals[3] = 81;
	};
	expect(transfer(before, 5).outcome).toBe("unknown");
});
test("label color names come from AE preferences with per-version key shapes", () => {
	const readNames = labelColorNames();
	expect(readNames.reason).toBe("");
	expect(readNames.names).toHaveLength(16);
	expect(readNames.names[4]).toBe("Rose");
	expect(readNames.names[0]).toBeNull();
	delete (host.app as { preferences?: unknown }).preferences;
	expect(labelColorNames().names.every((n) => n === null)).toBe(true);
});
