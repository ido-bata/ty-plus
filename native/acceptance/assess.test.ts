import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { assess, checks, summarize, targets } from "./assess";
import { cases, checkParity } from "./parity";

type Target = (typeof targets)[number];
function series(
	target: Target,
	build: { commit: string; macos: string; windows: string },
) {
	const os = target === "windows-x64" ? "windows" : "macos";
	return {
		commit: build.commit,
		artifact: build[os],
		env: {
			ae: "27",
			os,
			osVersion: "fixture",
			cpu: target.split("-")[1],
			device: "lab",
			query: "効果",
			cache: "cold",
			fixture: "a".repeat(64),
			cycles: 10,
		},
		samples: [1, 2, 3].map((n) => ({
			startupMs: n,
			searchMs: n,
			rssMiB: 100,
			failures: 0,
		})),
	};
}

function fixture() {
	const candidate = {
		commit: "a".repeat(40),
		macos: "a".repeat(64),
		windows: "b".repeat(64),
	};
	const baseline = {
		commit: "b".repeat(40),
		macos: "c".repeat(64),
		windows: "d".repeat(64),
	};
	return {
		candidate,
		baseline,
		runs: targets.map((target) => ({
			target,
			evidence: "synthetic",
			cep: series(target, baseline),
			native: series(target, candidate),
			results: Object.fromEntries(
				[...checks, ...cases]
					.filter((key) => target === "windows-x64" || key !== "UC-H07")
					.map((key) => [key, "PASS"]),
			),
			regressions: {} as Record<string, { cause: string; decision: string }>,
		})),
	};
}

test("paired series only advance to legacy evidence review", () => {
	const result = assess(fixture());
	expect(result.decision).toBe("REVIEW");
	expect(result.scope).toBe("legacy-parity");
	expect(result.runs[0].comparisons?.[0].before).toEqual({
		count: 3,
		median: 2,
		max: 3,
	});
	expect(summarize([8, 1, 2, 3])).toEqual({ count: 4, median: 2.5, max: 8 });
	expect(summarize([4, 8, 1]).median).toBe(4);
});

test("missing Windows, duplicate CPU and non-passing cases block", () => {
	const data = fixture();
	data.runs[2] = data.runs[1];
	data.runs[0].results.noCrash = "FAIL";
	data.runs[0].results["UC-C10"] = "BLOCKED";
	delete data.runs[0].results.originalIntact;
	expect(assess(data).blockers).toEqual([
		"macos-arm64 originalIntact: MISSING",
		"macos-arm64 noCrash: FAIL",
		"macos-arm64 UC-C10: BLOCKED",
		"macos-x64: expected one report, got 2",
		"windows-x64: expected one report, got 0",
	]);
});

test("all applicable UC outcomes and recovery checks are mandatory", () => {
	const data = fixture();
	data.runs[1].results["UC-J02"] = "NOT_RUN";
	data.runs[1].results.responsive = "FAIL";
	delete data.runs[2].results["UC-H07"];
	data.runs[2].results.rollback = "BLOCKED";
	expect(assess(data).blockers).toEqual([
		"macos-x64 responsive: FAIL",
		"macos-x64 UC-J02: NOT_RUN",
		"windows-x64 rollback: BLOCKED",
		"windows-x64 UC-H07: MISSING",
	]);
});

test("mismatched machine, data or sample count invalidates comparison", () => {
	const data = fixture();
	data.runs[0].native.env.device = "other";
	data.runs[1].native.samples.pop();
	data.runs[2].cep.env.fixture = "b".repeat(64);
	const result = assess(data);
	expect(result.blockers).toEqual(targets.map((t) => `${t}: unmatched series`));
	expect(result.runs.every((run) => !run.comparisons)).toBe(true);
});

test("a maximum regression needs explicit acceptance and cause", () => {
	const data = fixture();
	const run = data.runs[0];
	run.native.samples[2].failures = 1;
	expect(assess(data).decision).toBe("NO_GO");
	run.regressions.failures = { cause: " ", decision: "accept" };
	expect(() => assess(data)).toThrow(/cause/);
	run.regressions.failures.cause = "network outage";
	expect(assess(data).decision).toBe("REVIEW");
	run.results.noDataLoss = "FAIL";
	expect(assess(data).decision).toBe("NO_GO");
});

test("median regression is visible even when the maximum is unchanged", () => {
	const data = fixture();
	const run = data.runs[2];
	run.native.samples[1].startupMs = 2.5;
	run.regressions.startupMs = { cause: "extra disk read", decision: "reject" };
	const result = assess(data);
	expect(result.blockers).toEqual(["windows-x64: startupMs regression"]);
	expect(result.runs[2].comparisons?.[0]).toMatchObject({
		before: { median: 2, max: 3 },
		after: { median: 2.5, max: 3 },
		review: run.regressions.startupMs,
	});
});

test("invalid measurements, metadata and digests fail closed", () => {
	const data = fixture();
	const run = data.runs[0];
	run.native.artifact = "unknown";
	expect(() => assess(data)).toThrow(/artifact/);
	run.native.artifact = data.candidate.macos;
	for (const invalid of [-1, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
		run.native.samples[0].rssMiB = invalid;
		expect(() => assess(data)).toThrow(/rssMiB/);
	}
	run.native.samples[0].rssMiB = 1;
	run.evidence = " ";
	expect(() => assess(data)).toThrow(/evidence/);
	run.evidence = "synthetic";
	run.regressions.typo = { cause: "missing", decision: "accept" };
	expect(() => assess(data)).toThrow(/regressions/);
});

test("extra failures block even when median and maximum are unchanged", () => {
	const data = fixture();
	const { cep, native } = data.runs[0];
	for (const run of [cep, native]) {
		run.samples[2].failures = 2;
		run.samples.push({ ...run.samples[0] }, { ...run.samples[0] });
	}
	native.samples[4].failures = 1;
	const result = assess(data);
	expect(result.blockers).toEqual(["macos-arm64: failures regression"]);
	expect(
		result.runs[0].comparisons?.find((c) => c.metric === "failures")?.totals,
	).toEqual({ before: 2, after: 3 });
	native.samples[0].failures = Number.MAX_SAFE_INTEGER;
	expect(() => assess(data)).toThrow(/failure total/);
});

test("a comparison cannot use the same source at both ends", () => {
	const data = fixture();
	data.baseline.commit = data.candidate.commit;
	for (const run of data.runs) run.cep.commit = data.candidate.commit;
	expect(assess(data).decision).toBe("NO_GO");
});

test("bind both observations to the selected builds, OS and CPU", () => {
	const data = fixture();
	data.runs[0].native.artifact = data.candidate.windows;
	data.runs[1].cep.commit = data.candidate.commit;
	data.runs[2].cep.env.cpu = "arm64";
	data.runs[2].native.env.cpu = "arm64";
	expect(assess(data).blockers).toEqual(
		targets.map((t) => `${t}: build or platform mismatch`),
	);
});

test("two operating systems cannot refer to a single package", () => {
	const data = fixture();
	data.candidate.windows = data.candidate.macos;
	data.runs[2].native.artifact = data.candidate.windows;
	expect(assess(data).blockers).toEqual([
		"Distinct packages must not share a digest",
	]);
});

test("an unrecognized UC failure cannot silently disappear", () => {
	const data = fixture();
	data.runs[0].results["UC-Z99"] = "FAIL";
	expect(assess(data).decision).toBe("NO_GO");
});

test("a stale regression decision cannot be attributed to a new run", () => {
	const data = fixture();
	data.runs[0].regressions.searchMs = {
		cause: "shader warmup",
		decision: "reject",
	};
	expect(assess(data).decision).toBe("NO_GO");
});

function table(ids: string[]) {
	return ids.map((id) => `| ${id} | scenario | notes |`).join("\n");
}

test("mapping covers the matrix regardless of order or separate native scenarios", () => {
	const mapping = table([...cases].reverse());
	expect(checkParity(`${mapping}\n| AE-1102 | selection |\n`)).toBe(
		cases.length,
	);
	const extended = table([...cases, "UC-Z99"]);
	expect(checkParity(extended, extended)).toBe(cases.length + 1);
});

test("equal counts cannot mask duplicate, missing, malformed or unknown IDs", () => {
	const current = table(["UC-A01", "UC-C01"]);
	const duplicate = table(["UC-A01", "UC-A01"]);
	expect(() => checkParity(duplicate, current)).toThrow(
		"parity: duplicate UC-A01",
	);
	expect(() => checkParity(current, duplicate)).toThrow(
		"matrix: duplicate UC-A01",
	);
	expect(() => checkParity(table(["UC-A01", "UC-Z99"]), current)).toThrow(
		"missing [UC-C01], unknown [UC-Z99]",
	);
	expect(() => checkParity(table(["UC-A01", "UC-ABC"]), current)).toThrow(
		/malformed/,
	);
	expect(() => checkParity("", current)).toThrow("no use cases");
});

test("the native mapping carries over CEP outcomes including cross-feature journeys", () => {
	function rows(file: string) {
		const source = new URL(`../../docs/verification/${file}`, import.meta.url);
		return readFileSync(source, "utf8")
			.split("\n")
			.filter((row) => row.trimStart().startsWith("| UC-"))
			.map((row) =>
				row
					.split("|")
					.slice(1, -1)
					.map((cell) => cell.trim()),
			);
	}
	const legacy = new Map(
		rows("e2e-acceptance/use-case-matrix.md").map((row) => {
			const [id, scenario] = row;
			// Journeys put their evidence paths in the same cell as the result.
			const outcome = id.startsWith("UC-J")
				? row[3].split(" results/")[0]
				: row[5];
			return [id, [scenario, outcome]];
		}),
	);
	const current = rows("native-parity.md");
	expect(current).toHaveLength(cases.length);
	for (const row of current) {
		const [id, scenario, result, owner, ...coverage] = row;
		expect(legacy.get(id), id).toEqual([scenario, result]);
		expect(owner, id).toMatch(/#\d+/);
		expect(coverage, id).toHaveLength(5);
		expect(coverage.every(Boolean), id).toBe(true);
	}
});

test("the eight native workflows track implementation and both device gates separately", () => {
	const expected = [
		"#1102 選択を記憶・呼び戻し",
		"#1104 時間差フェード",
		"#1103 イーズの採取・転写",
		"#1098 名前付き設定",
		"#1098 時間整列",
		"#1122 Quick から再利用",
		"#1122 位置整列・分布",
		"#1122 アンカー移動",
	];
	const source = new URL(
		"../../docs/verification/native-parity.md",
		import.meta.url,
	);
	const section =
		readFileSync(source, "utf8")
			.split("## AE の新しい制作操作")[1]
			?.split("\n## ")[0] ?? "";
	const rows = section
		.split("\n")
		.filter((line) => /^\s*\|\s*#/.test(line))
		.map((line) =>
			line
				.trim()
				.split("|")
				.slice(1, -1)
				.map((cell) => cell.trim()),
		);
	expect(rows.map((row) => row[0]).sort()).toEqual(expected.sort());
	for (const row of rows) {
		expect(row, row[0]).toHaveLength(6);
		expect(row.every(Boolean), row[0]).toBe(true);
	}
});
