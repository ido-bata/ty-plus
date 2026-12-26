import { expect, test } from "bun:test";
import { example } from "./journey/fixture";

test("check the three fades and the same settings on a different time base", () => {
	expect(example(30).verify().fps).toBe(30);
	expect(example(24).verify().fps).toBe(24);
});

test("a busy panel cannot prove the preview was ready to apply", () => {
	const run = example(30);
	run.preview.state.pending = true;
	expect(run.verify).toThrow();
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
