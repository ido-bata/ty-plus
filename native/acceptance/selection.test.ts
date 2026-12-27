import { expect, test } from "bun:test";
import { verifyRecall, verifyTransfer } from "./selection";

function fixture() {
	const layers = [12, 16, 19].map((id, index) => ({
		id,
		renamed: false,
		index: index + 1,
		inPoint: 0,
		outPoint: 5,
		selected: index === 0,
		locked: false,
		expression: false,
		effects: 0,
		opacity: 50,
		keys: [0, 1].map((at) => ({
			selected: index === 0,
			time: at * (index + 1),
			value: index === 0 ? at * 100 : 90 - at * 50,
			auto: false,
			continuous: false,
			incoming: "BEZIER",
			outgoing: "BEZIER",
			inEase: { speed: 80, influence: 40 },
			outEase: { speed: 30, influence: 50 },
			samples: at ? [] : index === 0 ? [10, 40, 75] : [80, 70, 55],
		})),
	}));
	return {
		session: "isolated-source-01",
		build: "synthetic",
		comp: 7,
		fps: 30,
		layers,
	};
}

test("recall follows IDs after reorder without modifying unselected layers", () => {
	const saved = fixture();
	const moved = fixture();
	moved.layers.reverse();
	for (const [i, l] of moved.layers.entries()) {
		l.index = i + 1;
		l.selected = i === 1;
		l.renamed = l.id === 12;
	}
	const after = structuredClone(moved);
	for (const layer of after.layers) layer.selected = layer.id === 12;
	verifyRecall(saved, moved, after);
	const unchangedNames = structuredClone(moved);
	for (const layer of unchangedNames.layers) layer.renamed = false;
	const justReordered = structuredClone(after);
	for (const layer of justReordered.layers) layer.renamed = false;
	expect(() => verifyRecall(saved, unchangedNames, justReordered)).toThrow();
	after.layers[0].selected = true;
	expect(() => verifyRecall(saved, moved, after)).toThrow();
});

function transfer() {
	const source = fixture();
	const captured = structuredClone(source);
	const before = fixture();
	for (const layer of before.layers) {
		layer.selected = layer.id === 16;
		for (const key of layer.keys) key.selected = layer.selected;
	}
	const applied = structuredClone(before);
	const [first, last] = applied.layers[1].keys;
	first.outEase.speed = -7.5;
	last.inEase.speed = -20;
	first.samples = [85, 70, 52.5];
	const undo = structuredClone(before);
	const verify = () => verifyTransfer(source, captured, before, applied, undo);
	return { verify, captured, applied, undo };
}

test("match signed ease, side and three relative samples on an interval twice as long", () => {
	transfer().verify();
});

test("detect capture, side, shape, identity and undo errors", () => {
	const cases: ((run: ReturnType<typeof transfer>) => void)[] = [
		(run) => (run.captured.layers[0].keys[0].selected = false),
		(run) => run.applied.layers[1].keys[1].outEase.speed++,
		(run) => (run.applied.layers[1].keys[0].outEase.speed = 7.5),
		(run) => run.applied.layers[1].keys[0].samples[2]++,
		(run) => run.applied.layers[2].id++,
		(run) => run.undo.layers[1].effects++,
	];
	for (const change of cases) {
		const run = transfer();
		change(run);
		expect(run.verify).toThrow();
	}
});
