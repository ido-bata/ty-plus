import { verifyMotion } from "../timeline";

export function example(fps: 24 | 30) {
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
		session: `isolated-fixture-${fps}`,
		ae: "synthetic AE",
		os: "synthetic OS",
		build: "synthetic",
		comp: 3,
		fps,
		layers,
	};
	const state = {
		session: before.session,
		pending: false,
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
	return { before, preview, after, undo, verify };
}
