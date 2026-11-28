/**
 * React Doctor baseline gate.
 *
 * Runs the package-local `react-doctor@0.9.12 --json --no-score
 * --no-dead-code --no-supply-chain` against the project and fails when the
 * warning / error counts increase beyond the captured baseline. Only the
 * lint phase runs: the score API, dead-code worker, and Socket.dev
 * supply-chain check are all timing/network dependent and made this gate
 * nondeterministic (Issue #817). The baseline `score` field is kept for
 * reference only and is not compared.
 *
 * Baseline lives in `tools/check/.react-doctor-baseline.json` and is
 * updated only when the team raises the quality bar.
 *
 * Run with: bun run scripts/check/react-doctor-baseline.ts
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const BASELINE_PATH = resolve(ROOT, "tools/check/.react-doctor-baseline.json");
const EXPECTED_REACT_DOCTOR_VERSION = "0.9.12";

interface Baseline {
	score: number;
	warningCount: number;
	errorCount: number;
	capturedAt: string;
	capturedBy: string;
}

interface DoctorSummary {
	errorCount: number;
	warningCount: number;
	// `--no-score` keeps the score API (a remote, drifting signal) out of the
	// gate, so the report carries `null` here. The baseline `score` field is
	// kept for reference only.
	score: number | null;
	scoreLabel: string | null;
}

interface DoctorProject {
	directory: string | null;
	complete: boolean | null;
	skippedCheckReasons: UnknownRecord | null;
}

interface DoctorReport {
	ok: boolean;
	error: string | null;
	summary: DoctorSummary;
	projects: DoctorProject[];
}

type UnknownRecord = Record<string, unknown>;

const asRecord = (value: unknown, label: string): UnknownRecord => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(`${label} must be a JSON object`);
	}
	return value as UnknownRecord;
};

const readFiniteNumber = (value: unknown, label: string): number => {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new Error(`${label} must be a finite number`);
	}
	return value;
};

const readScore = (value: unknown, label: string): number => {
	const score = readFiniteNumber(value, label);
	if (score < 0 || score > 100) {
		throw new Error(`${label} must be between 0 and 100`);
	}
	return score;
};

const readCount = (value: unknown, label: string): number => {
	const count = readFiniteNumber(value, label);
	if (!Number.isInteger(count) || count < 0) {
		throw new Error(`${label} must be a non-negative integer`);
	}
	return count;
};

const readString = (value: unknown, label: string): string => {
	if (typeof value !== "string" || value.length === 0) {
		throw new Error(`${label} must be a non-empty string`);
	}
	return value;
};

export const parseBaseline = (value: unknown): Baseline => {
	const baseline = asRecord(value, "react-doctor baseline");
	return {
		score: readScore(baseline.score, "baseline.score"),
		warningCount: readCount(baseline.warningCount, "baseline.warningCount"),
		errorCount: readCount(baseline.errorCount, "baseline.errorCount"),
		capturedAt: readString(baseline.capturedAt, "baseline.capturedAt"),
		capturedBy: readString(baseline.capturedBy, "baseline.capturedBy"),
	};
};

export const parseDoctorReport = (value: unknown): DoctorReport => {
	const report = asRecord(value, "react-doctor report");
	if (typeof report.ok !== "boolean") {
		throw new Error("react-doctor report.ok must be a boolean");
	}
	const summary = asRecord(report.summary, "react-doctor report.summary");
	const score = summary.score;
	const scoreLabel = summary.scoreLabel;
	const projects = Array.isArray(report.projects)
		? report.projects.map((value) => {
				const project = asRecord(value, "react-doctor report.projects[]");
				const directory = project.directory;
				const complete = project.complete;
				const reasons = project.skippedCheckReasons;
				return {
					directory:
						typeof directory === "string" && directory.length > 0
							? directory
							: null,
					complete: typeof complete === "boolean" ? complete : null,
					skippedCheckReasons:
						typeof reasons === "object" &&
						reasons !== null &&
						!Array.isArray(reasons)
							? (reasons as UnknownRecord)
							: null,
				};
			})
		: [];
	const reportError = report.error;
	const errorMessage =
		typeof reportError === "object" &&
		reportError !== null &&
		!Array.isArray(reportError)
			? (reportError as UnknownRecord).message
			: null;
	return {
		ok: report.ok,
		error:
			typeof errorMessage === "string" && errorMessage.length > 0
				? errorMessage
				: null,
		summary: {
			errorCount: readCount(summary.errorCount, "report.summary.errorCount"),
			warningCount: readCount(
				summary.warningCount,
				"report.summary.warningCount",
			),
			score:
				typeof score === "number" && Number.isFinite(score)
					? readScore(score, "report.summary.score")
					: null,
			scoreLabel:
				typeof scoreLabel === "string" && scoreLabel.length > 0
					? scoreLabel
					: null,
		},
		projects,
	};
};

const loadBaseline = (): Baseline => {
	if (!existsSync(BASELINE_PATH)) {
		throw new Error(
			`react-doctor baseline not found at ${BASELINE_PATH}. ` +
				`Capture current counts first: bunx --no-install react-doctor@0.9.12 --json --no-cache --no-score --no-dead-code --no-supply-chain > report.json`,
		);
	}
	return parseBaseline(JSON.parse(readFileSync(BASELINE_PATH, "utf-8")));
};

const runDoctor = (): DoctorReport => {
	const result = spawnSync(
		"bunx",
		// `--no-score` disables the remote score API: the score is computed
		// server-side from the diagnostic set and drifts independently of the
		// code, which made the gate nondeterministic (Issue #817). Diagnostic
		// counts are the deterministic signal this gate is built on.
		// `--no-dead-code` / `--no-supply-chain` drop the two auxiliary phases
		// whose findings appear only when their workers happen to finish
		// (the dead-code worker has a machine-dependent ~120s timeout and the
		// supply-chain check depends on Socket.dev network reachability).
		// Their presence/absence made the warning count vary run to run;
		// the lint phase is the deterministic core this gate polices.
		[
			"--no-install",
			"react-doctor",
			"--json",
			"--no-cache",
			"--no-score",
			"--no-dead-code",
			"--no-supply-chain",
		],
		{
			cwd: ROOT,
			encoding: "utf-8",
			maxBuffer: 32 * 1024 * 1024,
			env: {
				...process.env,
				// Per-batch oxlint wall-clock ceiling. The 60s built-in default
				// is too tight for this repo's largest sources (e.g.
				// src/management/ae/jsx/host-bundle.ext.ts): timed-out batches
				// are split-retried under a hardcoded 180s budget and the
				// leftover files are skipped, so the analysed file set — and
				// therefore the warning count — varied per run (Issue #817).
				// This is a ceiling, not a target: healthy batches finish in
				// seconds, and a complete scan of this repo takes ~6 minutes.
				REACT_DOCTOR_OXLINT_SPAWN_TIMEOUT_MS: "600000",
			},
		},
	);
	// react-doctor exits non-zero when blocking-severity diagnostics exist
	// (default `--blocking error`), but it still emits a complete JSON
	// report on stdout. Parse it whenever possible so the baseline
	// comparison — not the raw exit code — decides the gate outcome.
	try {
		return parseDoctorReport(JSON.parse(result.stdout));
	} catch {
		process.stderr.write(result.stderr || "");
		throw new Error(
			`package-local react-doctor scan exited with status ${result.status} and produced no parseable report`,
		);
	}
};

const verifyDoctorVersion = (): void => {
	const result = spawnSync(
		"bunx",
		["--no-install", "react-doctor", "--version"],
		{ cwd: ROOT, encoding: "utf-8", maxBuffer: 1024 * 1024 },
	);
	if (result.status !== 0) {
		process.stderr.write(result.stderr || "");
		throw new Error(
			`package-local react-doctor version check exited with status ${result.status}`,
		);
	}

	const version = result.stdout.trim();
	if (version !== EXPECTED_REACT_DOCTOR_VERSION) {
		throw new Error(
			`react-doctor version mismatch: ${version || "unknown"} !== ${EXPECTED_REACT_DOCTOR_VERSION}`,
		);
	}
};

const main = (): void => {
	const baseline = loadBaseline();
	verifyDoctorVersion();
	const report = runDoctor();
	const { score, warningCount, errorCount } = report.summary;

	const failures: string[] = [];
	if (!report.ok) {
		failures.push(
			`react-doctor scan failed: ${report.error ?? "unknown error"}`,
		);
	}
	// A partial scan skips a nondeterministic subset of files, so its counts
	// cannot be compared against the baseline. Fail loudly instead of letting
	// a flaky lint batch silently move the warning count (Issue #817).
	for (const project of report.projects) {
		if (project.complete === false) {
			failures.push(
				`incomplete scan: ${project.directory ?? "unknown project"} ` +
					`(${JSON.stringify(project.skippedCheckReasons ?? {})})`,
			);
		}
	}
	if (score !== null && score < baseline.score) {
		failures.push(`score regressed: ${score} < baseline ${baseline.score}`);
	}
	if (warningCount > baseline.warningCount) {
		failures.push(
			`warning count regressed: ${warningCount} > baseline ${baseline.warningCount}`,
		);
	}
	if (errorCount > baseline.errorCount) {
		failures.push(
			`error count regressed: ${errorCount} > baseline ${baseline.errorCount}`,
		);
	}

	if (failures.length > 0) {
		process.stderr.write(
			`\n❌ react-doctor baseline gate FAILED\n${failures.map((f) => `  - ${f}`).join("\n")}\n`,
		);
		process.exit(1);
	}

	process.stdout.write(
		`\n✅ react-doctor baseline gate PASSED\n` +
			(score === null
				? "  score: disabled (--no-score)\n"
				: `  score: ${score} / 100 (${report.summary.scoreLabel})\n`) +
			`  warnings: ${warningCount} (baseline ${baseline.warningCount})\n` +
			`  errors: ${errorCount} (baseline ${baseline.errorCount})\n`,
	);
};

if (import.meta.main) {
	main();
}
