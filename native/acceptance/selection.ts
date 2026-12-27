import assert from "node:assert/strict";
import type { Key, Layer, Observation } from "./timeline";

type Ease = { speed: number; influence: number };
type TimedKey = Key & {
	inEase: Ease;
	outEase: Ease;
	continuous: boolean;
	auto: boolean;
	samples: number[];
};
type Readback = Omit<Observation, "layers"> & {
	layers: (Omit<Layer, "keys"> & { keys: TimedKey[] })[];
};

function sameFixture(first: Observation, rest: Observation[]) {
	assert.match(first.session, /^[a-zA-Z0-9-]{16,}$/);
	assert(first.build.trim() && first.comp > 0 && first.fps > 0);
	const { layers, ...identity } = first;
	assert(layers.length > 1);
	for (const sample of [first, ...rest]) {
		const { layers: observed, ...metadata } = sample;
		assert.deepEqual(metadata, identity);
		assert.equal(observed.length, new Set(observed.map((l) => l.id)).size);
		for (const [index, layer] of observed.entries()) {
			assert(Number.isSafeInteger(layer.id) && layer.id > 0);
			assert.equal(layer.index, index + 1);
		}
	}
}

function selection(frame: Observation) {
	const ids = new Set<number>();
	for (const layer of frame.layers) {
		if (layer.selected) ids.add(layer.id);
	}
	return ids;
}

export function verifyRecall(
	saved: Observation,
	moved: Observation,
	recalled: Observation,
) {
	sameFixture(saved, [moved, recalled]);
	const wanted = selection(saved);
	assert(wanted.size > 0);
	const original = new Map(saved.layers.map((layer) => [layer.id, layer]));
	assert.deepEqual(
		new Set(moved.layers.map((layer) => layer.id)),
		new Set(original.keys()),
	);
	assert(
		moved.layers.some((layer) => {
			const previous = original.get(layer.id);
			return (
				wanted.has(layer.id) &&
				previous?.renamed === false &&
				layer.renamed === true &&
				previous.index !== layer.index
			);
		}),
		"Rename and move at least one remembered layer before recall",
	);
	assert.notDeepEqual(wanted, selection(moved));
	assert.deepEqual(selection(recalled), wanted);
	assert.deepEqual(
		recalled.layers,
		moved.layers.map((layer) => ({
			...layer,
			selected: wanted.has(layer.id),
		})),
	);
}

function segment(record: Readback) {
	const layers = record.layers.filter((layer) => layer.selected);
	assert.equal(layers.length, 1);
	const layer = layers[0];
	const keys = layer.keys;
	assert.equal(layer.locked, false);
	assert.equal(layer.expression, false);
	const index = keys.findIndex((key) => key.selected);
	assert.equal(keys.filter((key) => key.selected).length, 2);
	const a = keys[index];
	const b = keys[index + 1];
	assert(a.selected && b?.selected && b.time > a.time && a.value !== b.value);
	assert(!a.auto && !b.auto && !a.continuous && !b.continuous);
	assert.equal(a.samples.length, 3);
	return { layer, a, b, index, rate: (b.value - a.value) / (b.time - a.time) };
}

function near(actual: number, expected: number, limit = 1e-5) {
	assert(Number.isFinite(actual) && Math.abs(actual - expected) <= limit);
}

export function verifyTransfer(
	source: Readback,
	captured: Readback,
	before: Readback,
	applied: Readback,
	undo: Readback,
) {
	sameFixture(source, [captured, before, applied, undo]);
	assert.deepEqual(captured, source, "Capturing the curve modified the source");
	assert.deepEqual(undo, before, "Undo did not restore the destination");
	const original = segment(source);
	const target = segment(before);
	const result = segment(applied);
	assert.notEqual(original.layer.id, target.layer.id);
	assert.equal(result.layer.id, target.layer.id);
	assert.equal(result.index, target.index);
	assert.notEqual(
		original.b.time - original.a.time,
		target.b.time - target.a.time,
	);
	assert(original.rate * target.rate < 0);
	assert.equal(result.a.outgoing, original.a.outgoing);
	assert.equal(result.b.incoming, original.b.incoming);
	assert.equal(original.a.outgoing, "BEZIER");
	assert.equal(original.b.incoming, "BEZIER");
	for (const [from, to] of [
		[original.a.outEase, result.a.outEase],
		[original.b.inEase, result.b.inEase],
	]) {
		near(to.speed, (from.speed * target.rate) / original.rate);
		near(to.influence, from.influence);
	}
	for (let i = 0; i < 3; i++) {
		near(
			(result.a.samples[i] - result.a.value) /
				(result.b.value - result.a.value),
			(original.a.samples[i] - original.a.value) /
				(original.b.value - original.a.value),
			1e-4,
		);
	}
	const expected = structuredClone(before);
	const layer = expected.layers[target.layer.index - 1];
	// Evaluated opacity can change inside the transferred interval.
	layer.opacity = result.layer.opacity;
	Object.assign(layer.keys[target.index], {
		outgoing: result.a.outgoing,
		outEase: result.a.outEase,
		samples: result.a.samples,
	});
	Object.assign(layer.keys[target.index + 1], {
		incoming: result.b.incoming,
		inEase: result.b.inEase,
	});
	assert.notDeepEqual(
		target.a.samples,
		result.a.samples,
		"Use a destination with a different initial curve",
	);
	assert.deepEqual(
		applied,
		expected,
		"A key, outer side, selection or another layer changed",
	);
}

if (import.meta.main) {
	const [action, ...paths] = process.argv.slice(2);
	assert(action === "recall" || action === "transfer");
	assert.equal(paths.length, action === "recall" ? 3 : 5);
	const [a, b, c, d, e] = await Promise.all(
		paths.map((path) => Bun.file(path).json()),
	);
	if (action === "recall") verifyRecall(a, b, c);
	else verifyTransfer(a, b, c, d, e);
	console.log("The supplied observations agree.");
}
