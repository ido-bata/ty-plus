import { readFileSync } from "node:fs";
import Ajv from "ajv";
import { cases, checkParity } from "./parity";

export const targets = ["macos-arm64", "macos-x64", "windows-x64"] as const;
export const checks = [
	"packageAudit",
	"freshInstall",
	"stableMigration",
	"v014Migration",
	"restart",
	"failedUpdate",
	"rollback",
	"originalIntact",
	"singleWriter",
	"workerExit",
	"withoutCep",
	"noCrash",
	"responsive",
	"noDataLoss",
] as const;
const metrics = ["startupMs", "searchMs", "rssMiB", "failures"] as const;
const nonempty = { type: "string", pattern: "\\S" };
const sha = { type: "string", pattern: "^(?!0+$)[a-f0-9]{40}$" };
const digest = { type: "string", pattern: "^(?!0+$)[a-f0-9]{64}$" };
function fields(names: readonly string[], schema: object) {
	return Object.fromEntries(names.map((key) => [key, schema]));
}
function record(properties: Record<string, unknown>) {
	return {
		type: "object",
		properties,
		required: Object.keys(properties),
		additionalProperties: false,
	};
}
const build = record({ commit: sha, macos: digest, windows: digest });
const count = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const env = record({
	os: { enum: ["macos", "windows"] },
	cpu: { enum: ["arm64", "x64"] },
	...fields(["osVersion", "ae", "device", "query", "cache"], nonempty),
	fixture: digest,
	cycles: { ...count, minimum: 1 },
});
const trial = record({
	...fields(metrics.slice(0, 3), { type: "number", exclusiveMinimum: 0 }),
	failures: count,
});
const series = record({
	commit: sha,
	artifact: digest,
	env,
	samples: { type: "array", items: trial, minItems: 2 },
});
type Metric = (typeof metrics)[number];
type Build = { commit: string; macos: string; windows: string };
type Series = {
	commit: string;
	artifact: string;
	env: Record<string, string | number> & { os: "macos" | "windows" };
	samples: Record<Metric, number>[];
};
type Run = {
	target: (typeof targets)[number];
	evidence: string;
	cep: Series;
	native: Series;
	results: Record<string, string>;
	regressions: Partial<
		Record<Metric, { cause: string; decision: "accept" | "reject" }>
	>;
};
type Report = { candidate: Build; baseline: Build; runs: Run[] };
const ajv = new Ajv({ ownProperties: true });
const validate = ajv.compile<Report>(
	record({
		candidate: build,
		baseline: build,
		runs: {
			type: "array",
			items: record({
				target: { enum: targets },
				evidence: nonempty,
				cep: series,
				native: series,
				results: {
					type: "object",
					additionalProperties: {
						enum: ["PASS", "FAIL", "BLOCKED", "NOT_RUN"],
					},
				},
				regressions: {
					type: "object",
					propertyNames: { enum: metrics },
					additionalProperties: record({
						cause: nonempty,
						decision: { enum: ["accept", "reject"] },
					}),
				},
			}),
		},
	}),
);

export function summarize(values: number[]) {
	const sorted = [...values].sort((x, y) => x - y);
	const n = sorted.length;
	if (!n) throw new Error("Empty sample");
	const middle = Math.floor(n / 2);
	return {
		count: n,
		median:
			n % 2 ? sorted[middle] : sorted[middle - 1] / 2 + sorted[middle] / 2,
		max: sorted[n - 1],
	};
}

function totalFailures(series: Series) {
	const total = series.samples.reduce((n, s) => n + s.failures, 0);
	if (!Number.isSafeInteger(total)) throw new Error("Invalid failure total");
	return total;
}

function compare(
	{ cep, native, regressions, target }: Run,
	blockers: string[],
) {
	return metrics.map((metric) => {
		const before = summarize(cep.samples.map((s) => s[metric]));
		const after = summarize(native.samples.map((s) => s[metric]));
		const totals =
			metric === "failures"
				? { before: totalFailures(cep), after: totalFailures(native) }
				: undefined;
		const regressed =
			after.median > before.median ||
			after.max > before.max ||
			(totals !== undefined && totals.after > totals.before);
		const review = regressions[metric];
		if (regressed && review?.decision !== "accept")
			blockers.push(`${target}: ${metric} regression`);
		if (!regressed && review)
			blockers.push(`${target}: unexpected ${metric} decision`);
		return { metric, before, after, totals, regressed, review };
	});
}

function matchesBuild(series: Series, expected: Build, target: Run["target"]) {
	return (
		`${series.env.os}-${series.env.cpu}` === target &&
		series.commit === expected.commit &&
		series.artifact === expected[series.env.os]
	);
}

export function assess(input: unknown) {
	if (!validate(input)) throw new Error(ajv.errorsText(validate.errors));
	const { candidate, baseline } = input;
	const blockers: string[] = [];
	if (candidate.commit === baseline.commit)
		blockers.push("Candidate and baseline have the same commit");
	if (
		new Set([
			candidate.macos,
			candidate.windows,
			baseline.macos,
			baseline.windows,
		]).size !== 4
	)
		blockers.push("Distinct packages must not share a digest");
	const runs = targets.map((target) => {
		const matches = input.runs.filter((run) => run.target === target);
		if (matches.length !== 1) {
			blockers.push(`${target}: expected one report, got ${matches.length}`);
			return { target };
		}
		const run = matches[0];
		const { cep, native, results, evidence } = run;
		const expected = new Set([...checks, ...cases]);
		if (target !== "windows-x64") expected.delete("UC-H07");
		for (const check of expected) {
			if (results[check] !== "PASS")
				blockers.push(`${target} ${check}: ${results[check] ?? "MISSING"}`);
		}
		for (const key of Object.keys(results)) {
			if (!expected.has(key))
				blockers.push(`${target}: unexpected result ${key}`);
		}
		if (
			!matchesBuild(cep, baseline, target) ||
			!matchesBuild(native, candidate, target)
		) {
			blockers.push(`${target}: build or platform mismatch`);
			return { target, evidence };
		}
		if (
			Object.keys(cep.env).some((k) => cep.env[k] !== native.env[k]) ||
			cep.samples.length !== native.samples.length
		) {
			blockers.push(`${target}: unmatched series`);
			return { target, evidence };
		}
		return {
			target,
			evidence,
			env: cep.env,
			comparisons: compare(run, blockers),
		};
	});
	return {
		scope: "legacy-parity",
		candidate,
		baseline,
		runs,
		blockers,
		decision: blockers.length ? "NO_GO" : "REVIEW",
	};
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const parityOnly = args[0] === "--check-parity";
	if (args.length !== (parityOnly ? 2 : 1)) {
		throw new Error("Expected report.json or --check-parity native-parity.md");
	}
	const path = parityOnly
		? args[1]
		: new URL("../../docs/verification/native-parity.md", import.meta.url);
	const matched = checkParity(readFileSync(path, "utf8"));
	if (parityOnly) {
		console.log(`Matched ${matched} legacy use cases`);
	} else {
		const result = assess(JSON.parse(readFileSync(args[0], "utf8")));
		console.log(JSON.stringify(result, null, 2));
		if (result.blockers.length) process.exitCode = 1;
	}
}
