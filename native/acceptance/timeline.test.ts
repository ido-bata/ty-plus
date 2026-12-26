import { expect, test } from "bun:test";
import { verifyMotion } from "./timeline";

function example(fps: 24 | 30) {
	const starts = fps === 30 ? [10, 10, 10, 0] : [2, 8, 17, 0];
	const values = fps === 30 ? [100, 60, 80, 35] : [20, 90, 45, 35];
	const layers = starts.map((frame, index) => ({
		id: 97 - index,
		index: index + 1,
		inPoint: frame / fps,
		outPoint: 4,
		selected: index !== 3,
		locked: false,
		expression: false,
		effects: 0,
		opacity: values[index],
		keys: [],
	}));
	const before = {
		session: "isolated-fixture-a",
		build: "synthetic",
		comp: 3,
		fps,
		layers,
	};
	const state = {
		session: before.session,
		editing: {
			busy: false,
			motion: {
				arguments: { interval: 2, duration: 6, order: "topFirst" },
				apply: { enabled: true, w: 180, h: 24 },
				preview: {
					comp: 3,
					fps,
					layers: layers.slice(0, 3).map((layer, index) => ({
						id: layer.id,
						index: layer.index,
						startFrame: starts[index] + index * 2,
						endFrame: starts[index] + index * 2 + 6,
						from: 0,
						to: layer.opacity,
					})),
				},
			},
		},
	};
	const preview = { ...structuredClone(before), state };
	const times =
		fps === 30
			? [
					[0.3334, 0.5333],
					[0.4, 0.6],
					[0.4667, 0.6667],
				]
			: [
					[0.0834, 0.3333],
					[0.4167, 0.6667],
					[0.875, 1.125],
				];
	const after = {
		...before,
		layers: layers.map((layer, i) => ({
			...layer,
			keys: (times[i] ?? []).map((time, n) => ({
				time,
				value: n ? layer.opacity : 0,
				incoming: "LINEAR",
				outgoing: "LINEAR",
				selected: false,
			})),
		})),
	};
	const undo = structuredClone(before);
	const verify = () => verifyMotion(before, preview, after, undo);
	return { preview, after, undo, verify };
}

test("check the three fades and the same settings on a different time base", () => {
	expect(example(30).verify().fps).toBe(30);
	expect(example(24).verify().fps).toBe(24);
});

test("reject wrong previews, host changes, unrelated writes, stale sessions and incomplete Undo", () => {
	for (const tamper of [
		(run: ReturnType<typeof example>) => run.preview.layers[2].opacity++,
		(run: ReturnType<typeof example>) =>
			run.preview.state.editing.motion.preview.layers[1].id++,
		(run: ReturnType<typeof example>) =>
			(run.after.layers[0].keys[0].time = 0.3333),
		(run: ReturnType<typeof example>) =>
			(run.after.layers[1].keys[1].value = 100),
		(run: ReturnType<typeof example>) =>
			(run.after.layers[2].keys[0].outgoing = "HOLD"),
		(run: ReturnType<typeof example>) => run.after.layers[3].effects++,
		(run: ReturnType<typeof example>) => (run.after.session += "-other"),
		(run: ReturnType<typeof example>) => (run.undo.layers[2].selected = false),
	]) {
		const run = example(30);
		tamper(run);
		expect(run.verify).toThrow();
	}
});
