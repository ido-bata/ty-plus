import { readFileSync } from "node:fs";
import Ajv from "ajv";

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
];
const metrics = ["startupMs", "searchMs", "rssMiB", "failures"] as const;
const nonempty = { type: "string", pattern: "\\S" };
const sha = { type: "string", pattern: "^[a-f0-9]{40}$" };
const digest = { type: "string", pattern: "^[a-f0-9]{64}$" };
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
const positive = { type: "integer", minimum: 1 };
const env = record({
	...fields(["os", "ae", "device", "query", "cache"], nonempty),
	fixture: digest,
	cycles: positive,
});
const trial = record({
	...fields(metrics.slice(0, 3), { type: "number", exclusiveMinimum: 0 }),
	failures: { type: "integer", minimum: 0 },
});
const series = record({
	env,
	samples: { type: "array", items: trial, minItems: 2 },
});
type Metric = (typeof metrics)[number];
type Series = {
	env: Record<string, string | number>;
	samples: Record<Metric, number>[];
};
type Run = {
	target: (typeof targets)[number];
	artifact: string;
	evidence: string;
	cep: Series;
	native: Series;
	results: Record<string, string>;
	regressions: Record<string, { cause: string; decision: string }>;
};
type Report = { candidate: string; baseline: string; runs: Run[] };
const validate = new Ajv().compile<Report>(
	record({
		candidate: sha,
		baseline: sha,
		runs: {
			type: "array",
			items: record({
				target: { enum: targets },
				artifact: digest,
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

const matrix = readFileSync(
	new URL(
		"../../docs/verification/e2e-acceptance/use-case-matrix.md",
		import.meta.url,
	),
	"utf8",
);
export const cases = Array.from(
	matrix.matchAll(/^\| (UC-[A-Z]\d+) \|/gm),
	(m) => m[1],
);
if (new Set(cases).size !== 91 || cases.length !== 91)
	throw new Error("Review changed acceptance matrix");

export function assess(input: unknown) {
	if (!validate(input)) throw new Error(new Ajv().errorsText(validate.errors));
	const blockers: string[] = [];
	const runs = targets.map((target) => {
		const matches = input.runs.filter((run) => run.target === target);
		if (matches.length !== 1) {
			blockers.push(`${target}: expected one report, got ${matches.length}`);
			return { target };
		}
		const { cep, native, results, artifact, evidence, regressions } =
			matches[0];
		for (const check of [...checks, ...cases]) {
			if (check === "UC-H07" && target !== "windows-x64") continue;
			if (results[check] !== "PASS")
				blockers.push(`${target} ${check}: ${results[check] ?? "MISSING"}`);
		}
		if (
			Object.keys(cep.env).some((k) => cep.env[k] !== native.env[k]) ||
			cep.samples.length !== native.samples.length
		) {
			blockers.push(`${target}: unmatched series`);
			return { target, artifact, evidence };
		}
		const comparisons = metrics.map((metric) => {
			const before = summarize(cep.samples.map((s) => s[metric]));
			const after = summarize(native.samples.map((s) => s[metric]));
			const totalFailures = (series: Series) =>
				series.samples.reduce((n, s) => n + s.failures, 0);
			const totals =
				metric === "failures"
					? { before: totalFailures(cep), after: totalFailures(native) }
					: undefined;
			const regressed =
				after.median > before.median ||
				after.max > before.max ||
				(totals !== undefined && totals.after > totals.before);
			if (regressed && regressions[metric]?.decision !== "accept")
				blockers.push(`${target}: ${metric} regression`);
			return {
				metric,
				before,
				after,
				totals,
				regressed,
				review: regressions[metric],
			};
		});
		return {
			target,
			artifact,
			evidence,
			env: cep.env,
			comparisons,
		};
	});
	return {
		candidate: input.candidate,
		baseline: input.baseline,
		runs,
		blockers,
		decision: blockers.length ? "NO_GO" : "REVIEW",
	};
}

if (import.meta.main) {
	const result = assess(JSON.parse(readFileSync(process.argv[2], "utf8")));
	console.log(JSON.stringify(result, null, 2));
	if (result.blockers.length) process.exitCode = 1;
}
