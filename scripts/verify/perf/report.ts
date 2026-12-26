#!/usr/bin/env bun
/**
 * Perf budget report for the #892 runtime program.
 *
 * Aggregates process-sampler JSONL output into per-process-name interval
 * metrics and checks them against budgets.json. Exits non-zero when any
 * budget is exceeded so the result can gate verification runs.
 *
 * Input formats (both emitted by process-sampler.ts):
 *   Windows: { ts, intervalMs, totalWsMB, totalCpuSec, processes: [{name,count,wsMB,cpuSec,pids}] }
 *   macOS:   { ts, name, pid, rssMB, cpu }   (one line per process per interval)
 *
 * Usage:
 *   bun scripts/verify/perf/report.ts --samples run.jsonl \
 *     --profile windows-devnode-dialog-churn [--budgets budgets.json] [--json]
 */

import { readFileSync } from "node:fs";
import path from "node:path";

export type ProcessSample = {
	name: string;
	count: number;
	wsMB: number;
};

export type IntervalAggregate = {
	ts: string;
	totalWsMB: number;
	processes: Map<string, ProcessSample>;
};

export type Budget = {
	maxCount?: number;
	maxWsMB?: number;
	/**
	 * Allowed percentage of intervals (of those where the process was seen)
	 * in which count may exceed maxCount before it is a violation. Process
	 * counts legitimately spike during crash-respawn clusters; a sustained
	 * elevation is what the budget guards against (#947). Absent = strict.
	 */
	maxCountExceedancePct?: number;
};

export type Profile = {
	description?: string;
	budgets: Record<string, Budget>;
	totalMaxWsMB?: number;
};

export type BudgetsFile = {
	version: number;
	profiles: Record<string, Profile>;
};

export type NameMetrics = {
	maxCount: number;
	maxWsMB: number;
	intervals: number;
};

export type Report = {
	profile: string;
	samples: string;
	intervals: number;
	metrics: Record<string, NameMetrics>;
	maxTotalWsMB: number;
	violations: string[];
	unbudgeted: string[];
};

const usage = (): never => {
	console.error(
		"usage: report.ts --samples <file.jsonl> --profile <name> [--budgets <file>] [--steady-after <seconds>] [--json]",
	);
	process.exit(2);
};

const parseArgs = () => {
	const argv = process.argv.slice(2);
	const get = (flag: string): string | null => {
		const eq = argv.find((a) => a.startsWith(`${flag}=`));
		if (eq !== null && eq !== undefined) return eq.slice(flag.length + 1);
		const i = argv.indexOf(flag);
		if (i < 0) return null;
		const value = argv[i + 1];
		if (value === null || value === undefined || value.startsWith("--"))
			usage();
		return value;
	};
	const samples = get("--samples");
	const profile = get("--profile");
	if (
		samples === null ||
		samples === undefined ||
		profile === null ||
		profile === undefined
	)
		usage();
	const steadyAfterRaw = get("--steady-after");
	const steadyAfterSec =
		steadyAfterRaw === null || steadyAfterRaw === undefined
			? 0
			: Number(steadyAfterRaw);
	if (!Number.isFinite(steadyAfterSec) || steadyAfterSec < 0) usage();
	return {
		samples: samples as string,
		profile: profile as string,
		budgets: get("--budgets") ?? path.join(import.meta.dir, "budgets.json"),
		json: argv.includes("--json"),
		steadyAfterSec,
	};
};

const isWindowsSample = (o: Record<string, unknown>): boolean =>
	Array.isArray(o.processes);

const isMacSample = (o: Record<string, unknown>): boolean =>
	typeof o.name === "string" && typeof o.pid === "number";

/** Fold raw JSONL lines into one aggregate per sampling interval. */
const aggregate = (lines: string[]): IntervalAggregate[] => {
	// macOS emits several lines per interval (one per process); group them
	// by timestamp so each interval yields the same shape as Windows.
	const macByTs = new Map<string, IntervalAggregate>();
	const out: IntervalAggregate[] = [];

	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed.startsWith("{")) continue;
		let obj: Record<string, unknown>;
		try {
			obj = JSON.parse(trimmed) as Record<string, unknown>;
		} catch {
			continue;
		}
		if (isWindowsSample(obj)) {
			const procs = (obj.processes as Array<Record<string, unknown>>).map(
				(p) => ({
					name: String(p.name),
					count: Number(p.count),
					wsMB: Number(p.wsMB),
				}),
			);
			out.push({
				ts: String(obj.ts),
				totalWsMB: Number(obj.totalWsMB ?? 0),
				processes: new Map(procs.map((p) => [p.name, p])),
			});
		} else if (isMacSample(obj)) {
			const ts = String(obj.ts);
			let agg = macByTs.get(ts);
			if (!agg) {
				agg = { ts, totalWsMB: 0, processes: new Map() };
				macByTs.set(ts, agg);
				out.push(agg);
			}
			const name = String(obj.name);
			const rssMB = Number(obj.rssMB ?? 0);
			const existing = agg.processes.get(name);
			if (existing) {
				existing.count += 1;
				existing.wsMB += rssMB;
			} else {
				agg.processes.set(name, { name, count: 1, wsMB: rssMB });
			}
			agg.totalWsMB += rssMB;
		}
	}
	return out;
};

const computeMetrics = (
	intervals: IntervalAggregate[],
): {
	metrics: Record<string, NameMetrics>;
	maxTotalWsMB: number;
	countSeries: Record<string, number[]>;
} => {
	const metrics: Record<string, NameMetrics> = {};
	const countSeries: Record<string, number[]> = {};
	let maxTotalWsMB = 0;
	for (const interval of intervals) {
		if (interval.totalWsMB > maxTotalWsMB) {
			maxTotalWsMB = interval.totalWsMB;
		}
		for (const [name, sample] of interval.processes) {
			const m = metrics[name] ?? {
				maxCount: 0,
				maxWsMB: 0,
				intervals: 0,
			};
			metrics[name] = m;
			m.intervals += 1;
			let series = countSeries[name];
			if (series === null || series === undefined) {
				series = [];
				countSeries[name] = series;
			}
			series.push(sample.count);
			if (sample.count > m.maxCount) m.maxCount = sample.count;
			if (sample.wsMB > m.maxWsMB) m.maxWsMB = sample.wsMB;
		}
	}
	return { metrics, maxTotalWsMB, countSeries };
};

const evaluate = (
	metrics: Record<string, NameMetrics>,
	maxTotalWsMB: number,
	profile: Profile,
	countSeries: Record<string, number[]> = {},
): { violations: string[]; unbudgeted: string[] } => {
	const violations: string[] = [];
	const unbudgeted: string[] = [];
	for (const [name, m] of Object.entries(metrics)) {
		const budget = profile.budgets[name];
		if (!budget) {
			unbudgeted.push(name);
			continue;
		}
		const maxCount = budget.maxCount;
		if (maxCount !== null && maxCount !== undefined) {
			const series = countSeries[name] ?? [];
			const allowedPct = budget.maxCountExceedancePct;
			if (allowedPct === null || allowedPct === undefined) {
				if (m.maxCount > maxCount) {
					violations.push(
						`${name}.count max=${m.maxCount} exceeds budget ${maxCount}`,
					);
				}
			} else {
				const over = series.filter((c) => c > maxCount).length;
				const pct = series.length === 0 ? 0 : (over / series.length) * 100;
				if (pct > allowedPct) {
					violations.push(
						`${name}.count exceeded budget ${maxCount} in ${pct.toFixed(1)}% of ${series.length} intervals (max=${m.maxCount}), allowed ${allowedPct}%`,
					);
				}
			}
		}
		if (
			budget.maxWsMB !== null &&
			budget.maxWsMB !== undefined &&
			m.maxWsMB > budget.maxWsMB
		) {
			violations.push(
				`${name}.wsMB max=${m.maxWsMB.toFixed(0)} exceeds budget ${budget.maxWsMB}`,
			);
		}
	}
	if (
		profile.totalMaxWsMB !== null &&
		profile.totalMaxWsMB !== undefined &&
		maxTotalWsMB > profile.totalMaxWsMB
	) {
		violations.push(
			`total.wsMB max=${maxTotalWsMB.toFixed(0)} exceeds budget ${profile.totalMaxWsMB}`,
		);
	}
	return { violations, unbudgeted };
};

/**
 * Drop intervals within `steadyAfterSec` of the earliest sample so
 * bring-up transients (engine pool fill, panel spawn) do not count
 * against steady-state budgets (#945).
 */
const steadyStateIntervals = (
	intervals: IntervalAggregate[],
	steadyAfterSec: number,
): IntervalAggregate[] => {
	if (steadyAfterSec <= 0 || intervals.length === 0) return intervals;
	const firstTs = Math.min(...intervals.map((i) => Date.parse(i.ts)));
	const cutoff = firstTs + steadyAfterSec * 1000;
	return intervals.filter((i) => Date.parse(i.ts) >= cutoff);
};

export { aggregate, computeMetrics, evaluate, steadyStateIntervals };

const main = (): void => {
	const args = parseArgs();
	const budgets = JSON.parse(readFileSync(args.budgets, "utf8")) as BudgetsFile;
	const profile = budgets.profiles[args.profile];
	if (!profile) {
		console.error(
			`unknown profile "${args.profile}" (available: ${Object.keys(budgets.profiles).join(", ")})`,
		);
		process.exit(2);
	}
	const lines = readFileSync(args.samples, "utf8").split("\n");
	const intervals = steadyStateIntervals(aggregate(lines), args.steadyAfterSec);
	if (intervals.length === 0) {
		console.error(`no valid samples in ${args.samples}`);
		process.exit(2);
	}
	const { metrics, maxTotalWsMB, countSeries } = computeMetrics(intervals);
	const { violations, unbudgeted } = evaluate(
		metrics,
		maxTotalWsMB,
		profile,
		countSeries,
	);
	const report: Report = {
		profile: args.profile,
		samples: args.samples,
		intervals: intervals.length,
		metrics,
		maxTotalWsMB,
		violations,
		unbudgeted,
	};
	if (args.json) {
		console.log(JSON.stringify(report, null, 2));
	} else {
		for (const [name, m] of Object.entries(metrics).sort()) {
			console.log(
				`${name.padEnd(24)} count max=${m.maxCount}  wsMB max=${m.maxWsMB.toFixed(0)}  (seen in ${m.intervals} intervals)`,
			);
		}
		console.log(`TOTAL wsMB max=${maxTotalWsMB.toFixed(0)}`);
		for (const v of violations) console.log(`VIOLATION ${v}`);
		for (const u of unbudgeted) console.log(`unbudgeted ${u}`);
		console.log(
			violations.length === 0
				? `PASS profile=${args.profile} intervals=${intervals.length}`
				: `FAIL profile=${args.profile} violations=${violations.length}`,
		);
	}
	process.exit(violations.length === 0 ? 0 : 1);
};

if (import.meta.main) {
	main();
}
