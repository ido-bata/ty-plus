import assert from "node:assert/strict";

export type Key = {
	time: number;
	value: number;
	incoming: string;
	outgoing: string;
	selected: boolean;
};
export type Layer = {
	id: number;
	renamed?: boolean;
	index: number;
	inPoint: number;
	outPoint: number;
	selected: boolean;
	effects: number;
	locked: boolean;
	expression: boolean;
	opacity: number;
	keys: Key[];
};
export type Observation = {
	session: string;
	build: string;
	ae?: string;
	os?: string;
	comp: number;
	fps: number;
	layers: Layer[];
};
type Preview = {
	session: string;
	pending: boolean;
	editing: {
		busy: boolean;
		motion: {
			arguments: { interval: number; duration: number; order: string };
			apply: { enabled: boolean; w: number; h: number };
			preview: {
				comp: number;
				fps: number;
				layers: {
					id: number;
					index: number;
					startFrame: number;
					endFrame: number;
					from: number;
					to: number;
				}[];
			};
		};
	};
};

function close(actual: number, expected: number, tolerance = 1e-6) {
	assert(
		Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
		`Expected ${expected}, got ${actual}`,
	);
}

function checkKey(key: Key, seconds: number, value: number) {
	close(key.time, seconds, 0.00005);
	close(key.value, value);
	assert.equal(key.incoming, "LINEAR");
	assert.equal(key.outgoing, "LINEAR");
}

export function verifyMotion(
	before: Observation,
	preview: Observation & { state: Preview },
	after: Observation,
	undo: Observation,
) {
	const { state, ...during } = preview;
	assert.match(before.session, /^[a-zA-Z0-9-]{16,}$/);
	assert(
		before.build.trim() && Number.isSafeInteger(before.comp) && before.comp > 0,
	);
	assert.deepEqual(during, before, "Planning must be read-only");
	assert.deepEqual(undo, before, "Undo must restore the original layers");
	assert.equal(state.session, before.session);
	assert.equal(state.pending, false, "Wait for the panel to finish loading");
	assert.equal(state.editing.busy, false);
	const motion = state.editing.motion;
	assert.deepEqual(motion.arguments, {
		interval: 2,
		duration: 6,
		order: "topFirst",
	});
	assert.equal(motion.apply.enabled, true);
	for (const size of [motion.apply.w, motion.apply.h]) {
		assert(Number.isFinite(size) && size > 0);
	}
	assert.equal(motion.preview.comp, before.comp);
	assert.equal(motion.preview.fps, before.fps);
	assert.equal(motion.preview.layers.length, 3);
	const { layers, ...identity } = before;
	const { layers: changed, ...afterIdentity } = after;
	assert.deepEqual(afterIdentity, identity);
	assert.equal(layers.length, 4);
	assert.equal(changed.length, layers.length);
	assert.equal(new Set(layers.map((layer) => layer.id)).size, 4);
	assert(before.fps === 30 || before.fps === 24);
	const starts = before.fps === 30 ? [10, 10, 10] : [2, 8, 17];
	const values = before.fps === 30 ? [100, 60, 80] : [20, 90, 45];
	for (const [index, layer] of layers.entries()) {
		assert.equal(layer.index, index + 1);
		assert(Number.isSafeInteger(layer.id) && layer.id > 0);
		assert.equal(layer.selected, index < 3);
		const result = changed[index];
		if (!layer.selected) {
			assert.deepEqual(result, layer);
			continue;
		}
		assert.equal(layer.locked, false);
		assert.equal(layer.expression, false);
		assert.deepEqual(layer.keys, []);
		close(layer.inPoint * before.fps, starts[index]);
		close(layer.opacity, values[index]);
		const first = starts[index] + index * 2;
		const last = first + 6;
		const row = motion.preview.layers[index];
		assert.equal(row.id, layer.id);
		assert.equal(row.index, layer.index);
		close(row.startFrame, first, before.fps * 0.0001);
		close(row.endFrame, last, before.fps * 0.0001);
		close(row.from, 0);
		close(row.to, layer.opacity);
		// Evaluated opacity depends on the current time. Check stored key values.
		assert.deepEqual({ ...result, keys: [], opacity: layer.opacity }, layer);
		assert.equal(result.keys.length, 2);
		const [start, end] = result.keys;
		assert(start.time >= layer.inPoint && end.time < layer.outPoint);
		checkKey(
			start,
			Math.max(
				Math.ceil(layer.inPoint * 10000 - 1e-9),
				Math.round((first / before.fps) * 10000),
			) / 10000,
			0,
		);
		checkKey(
			end,
			Math.round((last / before.fps) * 10000) / 10000,
			layer.opacity,
		);
	}
	return { fps: before.fps, build: before.build, session: before.session };
}

if (import.meta.main) {
	const paths = process.argv.slice(2);
	assert.equal(
		paths.length,
		4,
		"Supply before, preview, applied and Undo records.",
	);
	const records = await Promise.all(paths.map((path) => Bun.file(path).json()));
	const [before, preview, after, undo] = records;
	console.log(JSON.stringify(verifyMotion(before, preview, after, undo)));
}
