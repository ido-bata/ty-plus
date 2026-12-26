import { expect, test } from "bun:test";
import { example } from "./fixture";
import { verifyReuse } from "./reuse";

function trial(fps: 24 | 30): Parameters<typeof verifyReuse>[0] {
	const { before, preview, after, undo } = example(fps);
	const actions =
		fps === 30 ? ["adjust", "preview", "save"] : ["use-saved", "preview"];
	return {
		observations: [before, preview, after, undo],
		settings: JSON.stringify({
			version: 1,
			operation: "motion",
			arguments: preview.state.editing.motion.arguments,
		}),
		trace: {
			session: before.session,
			build: before.build,
			commit: "a".repeat(40),
			artifact: "b".repeat(64),
			events: [
				"select",
				"shown",
				...actions,
				"apply",
				"complete",
				"undo",
				"restored",
			].map((name, i) => ({ name, ms: i * 17 })),
		},
	};
}

test("review reuse on another time base with extra actions and observed intervals kept separate", () => {
	const second = trial(24);
	second.trace.events.splice(
		1,
		0,
		{ name: "reopen", ms: 3 },
		{ name: "reload", ms: 9 },
		{ name: "reselect", ms: 12 },
	);
	second.trace.events[4].ms = 28;
	const report = verifyReuse(trial(30), second);
	expect(report.status).toBe("REVIEW");
	expect(report.saved.steps).toBe(4);
	expect(report.reused.steps).toBe(6);
	expect(report.reused.extras).toEqual({ reload: 1, reselect: 1, reopen: 1 });
	expect(report.reused.selectionMs).toBe(28);
	expect(report.reused.applyMs).toBe(17);
	expect(report.reused.undoMs).toBe(17);
});

test("reject retyping, duplicate apply, unresolved timing, mixed evidence and incomplete restoration", () => {
	type Trial = ReturnType<typeof trial>;
	for (const tamper of [
		(r: Trial) => (r.trace.events[2].name = "adjust"),
		(r: Trial) => r.trace.events.splice(5, 0, { name: "apply", ms: 70 }),
		(r: Trial) => (r.trace.events[1].ms = 0),
		(r: Trial) => (r.trace.events[5].ms = 1),
		(r: Trial) => r.trace.events.pop(),
		(r: Trial) => (r.trace.session += "other"),
		(r: Trial) => (r.trace.artifact = "c".repeat(64)),
		(r: Trial) => (r.settings += " "),
		(r: Trial) => r.observations[2].layers[0].keys[1].value++,
		(r: Trial) => r.observations[3].layers[0].effects++,
	]) {
		const second = trial(24);
		tamper(second);
		expect(() => verifyReuse(trial(30), second)).toThrow();
	}
	const second = trial(24);
	second.trace.session = trial(30).trace.session;
	for (const observation of second.observations)
		observation.session = second.trace.session;
	second.observations[1].state.session = second.trace.session;
	expect(() => verifyReuse(trial(30), second)).toThrow("separate session");
});
