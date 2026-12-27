import assert from "node:assert/strict";
import type { Layer, Observation } from "./timeline";

type Tile = {
	preset: string;
	placement: string;
	title: string;
	unavailable: string | null;
	x: number;
	y: number;
	w: number;
	h: number;
};

type Capture = Omit<Observation, "layers"> & {
	ae: string;
	os: string;
	layers: (Layer & { effectTypes: string[] })[];
	state: {
		session: string;
		status: string;
		pending: boolean;
		editing: { busy: boolean };
		tiles: Tile[];
	};
};

// A deliberately small fixture: one composition, three layers, two placements
// of the same FFX, no initial effects. This is not a general preset oracle.
function observe(record: Capture, original: Capture) {
	const { state, ...host } = record;
	assert.match(host.session, /^[a-zA-Z0-9-]{16,}$/);
	assert(host.build.trim() && host.os.trim() && host.ae.trim());
	assert(Number.isSafeInteger(host.comp) && host.comp > 0 && host.fps > 0);
	assert.equal(host.layers.length, 3);
	assert.equal(new Set(host.layers.map((l) => l.id)).size, 3);
	for (const [index, layer] of host.layers.entries()) {
		assert.equal(layer.index, index + 1);
		assert(Number.isSafeInteger(layer.id) && layer.id > 0);
		assert.equal(layer.effects, layer.effectTypes.length);
	}
	assert.equal(state.session, host.session);
	assert.equal(state.pending, false);
	assert.equal(state.editing.busy, false);
	assert.equal(state.tiles.length, 2);
	const [a, b] = state.tiles;
	assert(a.preset.trim() && a.title.trim());
	assert.equal(a.preset, b.preset);
	assert.equal(a.title, b.title);
	assert.notEqual(a.placement, b.placement);
	for (const [index, tile] of state.tiles.entries()) {
		assert(tile.placement.trim());
		assert([tile.x, tile.y, tile.w, tile.h].every(Number.isFinite));
		assert(tile.w > 0 && tile.h > 0 && tile.x >= 0 && tile.y >= 0);
		const first = original.state.tiles[index];
		assert.equal(tile.preset, first.preset);
		assert.equal(tile.placement, first.placement);
		assert.equal(tile.title, first.title);
	}
	assert(a.y + a.h <= b.y || (a.y === b.y && a.x + a.w <= b.x));
	return host;
}

export function verifyPreset(
	effect: string,
	before: Capture,
	applied: Capture,
	reopened: Capture,
	undo: Capture,
) {
	assert(effect.trim());
	const start = observe(before, before);
	assert.equal(start.layers.filter((l) => l.selected).length, 2);
	assert(start.layers.every((layer) => layer.effects === 0));
	for (const frame of [before, applied, reopened, undo])
		for (const tile of frame.state.tiles) assert.equal(tile.unavailable, null);
	const expected = structuredClone(start);
	for (const layer of expected.layers) {
		if (!layer.selected) continue;
		layer.effectTypes.push(effect);
		layer.effects++;
	}
	assert.match(applied.state.status, /^Preset applied\./);
	assert.deepEqual(observe(applied, before), expected);
	assert.deepEqual(observe(reopened, before), expected);
	assert.deepEqual(observe(undo, before), start);
}

export function verifyRejection(
	kind: "missing" | "empty",
	before: Capture,
	rejected: Capture,
) {
	const start = observe(before, before);
	assert.deepEqual(observe(rejected, before), start);
	if (kind === "empty") {
		assert(start.layers.every((layer) => !layer.selected));
		assert.match(rejected.state.status, /select layers?/i);
	} else {
		assert.equal(start.layers.filter((l) => l.selected).length, 2);
		for (const tile of rejected.state.tiles)
			assert.match(tile.unavailable ?? "", /missing preset/i);
	}
}

if (import.meta.main) {
	const [mode, ...args] = process.argv.slice(2);
	const read = async (path: string): Promise<Capture> => Bun.file(path).json();
	if (mode === "apply") {
		assert.equal(args.length, 5);
		const [effect, ...paths] = args;
		const [a, b, c, d] = await Promise.all(paths.map(read));
		verifyPreset(effect, a, b, c, d);
	} else {
		assert(mode === "missing" || mode === "empty");
		assert.equal(args.length, 2);
		verifyRejection(mode, await read(args[0]), await read(args[1]));
	}
	console.log("The supplied preset observations agree.");
}
