import { describe, expect, it } from "vitest";
import {
	aggregate,
	computeMetrics,
	evaluate,
	type Profile,
	steadyStateIntervals,
} from "./perf-report";

const windowsLine = (ts: string, totalWsMB: number, procs: unknown[]) =>
	JSON.stringify({
		ts,
		intervalMs: 5000,
		totalWsMB,
		totalCpuSec: 1,
		processes: procs,
	});

const macLine = (ts: string, name: string, pid: number, rssMB: number) =>
	JSON.stringify({ ts, name, pid, rssMB, cpu: "00:01" });

describe("aggregate", () => {
	it("folds Windows aggregate lines into per-interval process maps", () => {
		const lines = [
			windowsLine("2026-01-01T00:00:00Z", 100, [
				{
					name: "CEPHtmlEngine",
					count: 3,
					wsMB: 90,
					cpuSec: 1,
					pids: [1, 2, 3],
				},
				{ name: "AfterFX", count: 1, wsMB: 10, cpuSec: 0.5, pids: [9] },
			]),
		];
		const out = aggregate(lines);
		expect(out).toHaveLength(1);
		expect(out[0]?.totalWsMB).toBe(100);
		expect(out[0]?.processes.get("CEPHtmlEngine")).toEqual({
			name: "CEPHtmlEngine",
			count: 3,
			wsMB: 90,
		});
	});

	it("groups macOS per-process lines sharing a timestamp into one interval", () => {
		const lines = [
			macLine("2026-01-01T00:00:00Z", "CEPHtmlEngine", 11, 30),
			macLine("2026-01-01T00:00:00Z", "CEPHtmlEngine", 12, 40),
			macLine("2026-01-01T00:00:00Z", "AfterFX", 9, 200),
			macLine("2026-01-01T00:00:05Z", "CEPHtmlEngine", 11, 35),
		];
		const out = aggregate(lines);
		expect(out).toHaveLength(2);
		expect(out[0]?.processes.get("CEPHtmlEngine")).toEqual({
			name: "CEPHtmlEngine",
			count: 2,
			wsMB: 70,
		});
		expect(out[0]?.totalWsMB).toBe(270);
	});

	it("skips blank and non-JSON lines", () => {
		const out = aggregate(["", "noise", "{bad json", windowsLine("t", 1, [])]);
		expect(out).toHaveLength(1);
	});
});

describe("computeMetrics", () => {
	it("keeps per-name maxima across intervals", () => {
		const intervals = aggregate([
			windowsLine("t1", 100, [{ name: "CEPHtmlEngine", count: 2, wsMB: 50 }]),
			windowsLine("t2", 120, [
				{ name: "CEPHtmlEngine", count: 5, wsMB: 80 },
				{ name: "AfterFX", count: 1, wsMB: 40 },
			]),
		]);
		const { metrics, maxTotalWsMB } = computeMetrics(intervals);
		expect(metrics.CEPHtmlEngine?.maxCount).toBe(5);
		expect(metrics.CEPHtmlEngine?.maxWsMB).toBe(80);
		expect(metrics.AfterFX?.intervals).toBe(1);
		expect(maxTotalWsMB).toBe(120);
	});
});

describe("evaluate", () => {
	const profile: Profile = {
		budgets: {
			CEPHtmlEngine: { maxCount: 10, maxWsMB: 1000 },
		},
		totalMaxWsMB: 5000,
	};

	it("passes when all metrics are within budgets", () => {
		const { violations, unbudgeted } = evaluate(
			{ CEPHtmlEngine: { maxCount: 8, maxWsMB: 900, intervals: 3 } },
			4000,
			profile,
		);
		expect(violations).toEqual([]);
		expect(unbudgeted).toEqual([]);
	});

	it("reports count and ws violations independently", () => {
		const { violations } = evaluate(
			{
				CEPHtmlEngine: { maxCount: 12, maxWsMB: 2000, intervals: 3 },
			},
			4000,
			profile,
		);
		expect(violations).toHaveLength(2);
		expect(violations[0]).toContain("count");
		expect(violations[1]).toContain("wsMB");
	});

	it("reports total ws violation and unbudgeted names without failing them", () => {
		const { violations, unbudgeted } = evaluate(
			{
				CEPHtmlEngine: { maxCount: 1, maxWsMB: 10, intervals: 1 },
				StrayProc: { maxCount: 99, maxWsMB: 99999, intervals: 1 },
			},
			6000,
			profile,
		);
		expect(violations).toHaveLength(1);
		expect(violations[0]).toContain("total.wsMB");
		expect(unbudgeted).toEqual(["StrayProc"]);
	});
});

describe("evaluate with maxCountExceedancePct", () => {
	const churnProfile: Profile = {
		budgets: {
			CEPHtmlEngine: {
				maxCount: 10,
				maxWsMB: 1000,
				maxCountExceedancePct: 20,
			},
		},
	};
	const metrics = {
		CEPHtmlEngine: { maxCount: 15, maxWsMB: 500, intervals: 10 },
	};

	it("passes when exceedance stays within the allowed percentage", () => {
		// 2 of 10 intervals above budget = 20%
		const { violations } = evaluate(metrics, 1000, churnProfile, {
			CEPHtmlEngine: [15, 15, 5, 5, 5, 5, 5, 5, 5, 5],
		});
		expect(violations).toEqual([]);
	});

	it("fails when exceedance exceeds the allowed percentage", () => {
		// 3 of 10 intervals above budget = 30%
		const { violations } = evaluate(metrics, 1000, churnProfile, {
			CEPHtmlEngine: [15, 15, 15, 5, 5, 5, 5, 5, 5, 5],
		});
		expect(violations).toHaveLength(1);
		expect(violations[0]).toContain("30.0%");
	});

	it("still applies wsMB peak strictly", () => {
		const { violations } = evaluate(
			{ CEPHtmlEngine: { maxCount: 5, maxWsMB: 2000, intervals: 10 } },
			1000,
			churnProfile,
			{ CEPHtmlEngine: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5] },
		);
		expect(violations).toHaveLength(1);
		expect(violations[0]).toContain("wsMB");
	});
});

describe("steadyStateIntervals", () => {
	const lines = [
		windowsLine("2026-01-01T00:00:00Z", 100, [
			{ name: "CEPHtmlEngine", count: 80, wsMB: 90, cpuSec: 1, pids: [1] },
		]),
		windowsLine("2026-01-01T00:00:05Z", 100, [
			{ name: "CEPHtmlEngine", count: 80, wsMB: 90, cpuSec: 1, pids: [1] },
		]),
		windowsLine("2026-01-01T00:00:10Z", 100, [
			{ name: "CEPHtmlEngine", count: 40, wsMB: 90, cpuSec: 1, pids: [1] },
		]),
		windowsLine("2026-01-01T00:00:15Z", 100, [
			{ name: "CEPHtmlEngine", count: 40, wsMB: 90, cpuSec: 1, pids: [1] },
		]),
	];

	it("drops intervals inside the warm-up window", () => {
		const out = steadyStateIntervals(aggregate(lines), 10);
		expect(out).toHaveLength(2);
		expect(out[0]?.ts).toBe("2026-01-01T00:00:10Z");
	});

	it("keeps all intervals when steady-after is zero", () => {
		expect(steadyStateIntervals(aggregate(lines), 0)).toHaveLength(4);
	});

	it("excludes a bring-up count spike from steady metrics", () => {
		const steady = steadyStateIntervals(aggregate(lines), 10);
		const { metrics } = computeMetrics(steady);
		expect(metrics.CEPHtmlEngine?.maxCount).toBe(40);
	});
});
