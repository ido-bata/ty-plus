// Read only previously collected ty-plus observations. Never drive the host.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { verifyMotion } from "../timeline";

type Evidence = {
	observations: Parameters<typeof verifyMotion>;
	settings: string;
	trace: {
		session: string;
		build: string;
		commit: string;
		artifact: string;
		events: { name: string; ms: number }[];
	};
};

function measure({ observations, trace, settings }: Evidence, fps: 24 | 30) {
	const { session, build, fps: observed } = verifyMotion(...observations);
	assert.equal(fps, observed);
	assert.equal(session, trace.session);
	assert.equal(build, trace.build);
	assert.match(trace.commit, /^(?!0+$)[a-f0-9]{40}$/);
	assert.match(trace.artifact, /^(?!0+$)[a-f0-9]{64}$/);
	const [before, preview] = observations;
	const { ae, os } = before;
	assert(
		typeof ae === "string" && ae.trim() && typeof os === "string" && os.trim(),
	);
	assert.deepEqual(JSON.parse(settings), {
		version: 1,
		operation: "motion",
		arguments: preview.state.editing.motion.arguments,
	});

	const order =
		fps === 30
			? [
					"select",
					"shown",
					"adjust",
					"preview",
					"save",
					"apply",
					"complete",
					"undo",
					"restored",
				]
			: [
					"select",
					"shown",
					"use-saved",
					"preview",
					"apply",
					"complete",
					"undo",
					"restored",
				];
	const times = new Map<string, number>();
	const extras = { reload: 0, reselect: 0, reopen: 0 };
	assert(Array.isArray(trace.events));
	let last = -1;
	let steps = 0;
	for (const { name, ms } of trace.events) {
		assert(
			Number.isFinite(ms) && ms >= 0 && ms >= last,
			"Use one monotonic clock per trial",
		);
		last = ms;
		if (name === "reload" || name === "reselect" || name === "reopen") {
			assert(times.has("select") && !times.has("complete"));
			extras[name]++;
			steps++;
			continue;
		}
		assert(
			times.size < order.length && order[times.size] === name,
			"Unexpected or repeated action",
		);
		times.set(name, ms);
		if (["select", "adjust", "save", "use-saved", "apply"].includes(name))
			steps++;
	}
	assert.equal(times.size, order.length, "Incomplete action log");
	function elapsed(start: string, end: string) {
		const from = times.get(start);
		const to = times.get(end);
		assert(
			from !== undefined && to !== undefined && to > from,
			"Insufficient timing resolution",
		);
		return to - from;
	}
	return {
		session,
		build,
		ae,
		os,
		fps,
		steps,
		extras,
		selectionMs: elapsed("select", "shown"),
		applyMs: elapsed("apply", "complete"),
		undoMs: elapsed("undo", "restored"),
	};
}

export function verifyReuse(first: Evidence, second: Evidence) {
	const saved = measure(first, 30);
	const reused = measure(second, 24);
	assert.notEqual(
		saved.session,
		reused.session,
		"Reuse requires a separate session",
	);
	assert.equal(saved.build, reused.build);
	assert.equal(saved.os, reused.os);
	assert.equal(saved.ae, reused.ae);
	assert.equal(first.trace.commit, second.trace.commit);
	assert.equal(first.trace.artifact, second.trace.artifact);
	assert.equal(
		first.settings,
		second.settings,
		"Saved settings changed between trials",
	);
	return {
		status: "REVIEW",
		commit: first.trace.commit,
		artifact: first.trace.artifact,
		settingsSha256: createHash("sha256").update(first.settings).digest("hex"),
		saved,
		reused,
	};
}

async function load(folder: string): Promise<Evidence> {
	const read = (name: string) => Bun.file(join(folder, name)).json();
	return {
		observations: [
			await read("before.json"),
			await read("preview.json"),
			await read("after.json"),
			await read("undo.json"),
		],
		settings: await Bun.file(join(folder, "motion.json")).text(),
		trace: await read("trace.json"),
	};
}

if (import.meta.main) {
	const folders = process.argv.slice(2);
	assert.equal(
		folders.length,
		2,
		"Supply the 30 fps and 24 fps observation folders",
	);
	console.log(
		JSON.stringify(verifyReuse(await load(folders[0]), await load(folders[1]))),
	);
}
