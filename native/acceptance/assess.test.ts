import { expect, test } from "bun:test";
import { assess, cases, checks, summarize, targets } from "./assess";

function series() {
	return {
		env: {
			ae: "27",
			os: "fixture",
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
	return {
		candidate: "a".repeat(40),
		baseline: "b".repeat(40),
		runs: targets.map((target) => ({
			target,
			artifact: "f".repeat(64),
			evidence: "synthetic",
			cep: series(),
			native: series(),
			results: Object.fromEntries(
				[...checks, ...cases].map((key) => [key, "PASS"]),
			),
			regressions: {} as Record<string, { cause: string; decision: string }>,
		})),
	};
}
test("paired series only advance to evidence review", () => {
	expect(assess(fixture()).decision).toBe("REVIEW");
	expect(summarize([8, 1, 2, 3])).toEqual({ count: 4, median: 2.5, max: 8 });
	expect(summarize([4, 8, 1]).median).toBe(4);
});
test("missing Windows, duplicate CPU and non-passing cases block", () => {
	const data = fixture();
	data.runs[2] = data.runs[1];
	data.runs[0].results.noCrash = "FAIL";
	data.runs[0].results["UC-C10"] = "BLOCKED";
	delete data.runs[0].results.originalIntact;
	expect(assess(data).blockers.length).toBe(5);
});
test("mismatched machine or sample count invalidates comparison", () => {
	const data = fixture();
	data.runs[0].native.env.device = "other";
	data.runs[1].native.samples.pop();
	expect(assess(data).blockers.length).toBe(2);
});
test("maximum regression needs explicit acceptance and cause", () => {
	const data = fixture();
	const run = data.runs[0];
	run.native.samples[2].failures = 1;
	expect(assess(data).decision).toBe("NO_GO");
	run.regressions.failures = { cause: " ", decision: "accept" };
	expect(() => assess(data)).toThrow();
	run.regressions.failures.cause = "network outage";
	expect(assess(data).decision).toBe("REVIEW");
	run.results.noDataLoss = "FAIL";
	expect(assess(data).decision).toBe("NO_GO");
});
test("invalid measurements and digests fail closed", () => {
	const data = fixture();
	data.runs[0].artifact = "unknown";
	expect(() => assess(data)).toThrow();
	data.runs[0].artifact = "d".repeat(64);
	data.runs[0].native.samples[0].rssMiB = -1;
	expect(() => assess(data)).toThrow();
});
test("extra failures block even when median and maximum are unchanged", () => {
	const data = fixture();
	const { cep, native } = data.runs[0];
	for (const run of [cep, native]) {
		run.samples[2].failures = 2;
		run.samples.push({ ...run.samples[0] }, { ...run.samples[0] });
	}
	native.samples[4].failures = 1;
	expect(assess(data).blockers).toEqual(["macos-arm64: failures regression"]);
});
