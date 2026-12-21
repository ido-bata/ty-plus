#!/usr/bin/env bun
/**
 * Repo-side ratchet for guard's built-in (non-adapter) violations.
 *
 * `.guard/baseline.json` only suppresses external adapter findings; built-in
 * structural checks can never be baselined by guard itself (guard ADR-0008),
 * and a repository cannot weaken the user-level rule catalog. Until the
 * remaining built-in debt is paid down under #980, `.guard/builtin-baseline.txt`
 * records the violation set that existed when the hook started enforcing
 * "new violations only" semantics.
 *
 * This module is a *ratchet*, not a snapshot filter:
 *
 * - The approved baseline is the ledger committed at HEAD
 *   (`.guard/builtin-baseline.txt`), never an unstaged working-tree edit.
 *   Both the staged (index) and working-tree copies must be subsets of the
 *   HEAD ledger — expansion is rejected whether it is staged or not, and the
 *   staged copy is the set used for suppression because `guard check`
 *   evaluates the index.
 * - Violations are suppressed only from a normally completed `guard check`
 *   run: exit status, the terminal summary line, and the parsed block counts
 *   must all agree (see "Guard output contract" below). Interrupted, partial,
 *   or inconsistent output fails closed.
 * - `snapshot` regenerates the ledger from a fresh `guard check`, but refuses
 *   to write any signature that is not already in the committed ledger, so
 *   the ledger can only shrink or stay equal.
 *
 * Bootstrap exception: when no ledger exists at HEAD the first introduction
 * of `.guard/builtin-baseline.txt` is allowed — the entire file is new and
 * reviewable in that commit's diff. Once committed, every later version is
 * shrink-only.
 *
 * ## Guard output contract (guard 0.1.x, src/report.rs + src/main.rs)
 *
 * `guard check` prints one report to stdout and exits:
 *
 * - `violation[<rule>] <check>: <path>` followed by `  <condition>` and an
 *   optional `  suggestion: ...` line — required (blocking) findings.
 * - `warning[<rule>] <check>: <path>` — advisory (`required: false`) rule
 *   findings; same block shape, distinguished from diagnostics by the `] `
 *   (space) after the rule id instead of `]:`.
 * - `error[<rule>]: <message>` / `warning[<rule>]: <message>` — check
 *   diagnostics (infra failures); `error[` is required and never
 *   suppressible.
 * - Terminal summary: `guard: no violations` or
 *   `guard: N violation(s), M diagnostic(s)[, W warning(s)]`, where N/M/W
 *   count ALL blocks including advisory ones.
 *
 * Exit codes: 0 = clean or advisory-only; 1 = at least one required
 * violation/diagnostic, OR an early infra failure that prints `guard: ...`
 * to stderr and produces NO report (no summary line); 2 = usage error.
 * The pre-commit hook merges stderr into the captured stream, so the parser
 * tolerates interleaved noise but requires the summary line and exact count
 * agreement — anything else is treated as incomplete and rejected.
 *
 * Removal conditions: delete this module, the ledger, and the hook's filter
 * stage once `guard check` reports `guard: no violations` for built-in rules
 * (debt paid down under #980), or when guard grows a native built-in
 * baseline mechanism — then the plain `guard check` exit status is
 * sufficient. Expansion of the ledger is intentionally unsupported: new
 * built-in violations must be fixed, not recorded.
 *
 * Run:    `bun scripts/git-hooks/builtin-baseline.ts snapshot`
 *         (re-runs `guard check` and rewrites the ledger; shrink-only)
 * Filter: `guard check | bun scripts/git-hooks/builtin-baseline.ts filter <exit-code>`
 *         (exit 0 only when the run completed normally and every blocking
 *         violation is already in the staged ledger)
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const BASELINE_REPO_PATH = ".guard/builtin-baseline.txt";
const BASELINE_HEAD_SPEC = `HEAD:${BASELINE_REPO_PATH}`;
const BASELINE_INDEX_SPEC = `:${BASELINE_REPO_PATH}`;
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

interface ViolationBlock {
	header: string;
	condition: string;
	raw: string;
}

type Summary =
	| { kind: "none" }
	| {
			kind: "counts";
			violations: number;
			diagnostics: number;
			warnings: number | null;
	  }
	| null;

interface GuardReport {
	/** Required (`violation[...]`) blocks only; advisory findings are counted. */
	violations: ViolationBlock[];
	/** `error[...]` required diagnostics — never suppressible. */
	requiredDiagnostics: string[];
	advisoryViolations: number;
	advisoryDiagnostics: number;
	summary: Summary;
	/** True only when a terminal summary exists and agrees with the blocks. */
	complete: boolean;
	problem: string | null;
}

const SUMMARY_NONE = "guard: no violations";
const SUMMARY_RE =
	/^guard: (\d+) violation\(s\), (\d+) diagnostic\(s\)(?:, (\d+) warning\(s\))?$/;

/**
 * Parse `guard check` output and verify it is a complete, self-consistent
 * report. Any deviation — missing summary, count mismatch, unknown warning
 * shape — marks the report incomplete so callers fail closed.
 */
function parseGuardOutput(output: string): GuardReport {
	const lines = output.split("\n");
	const violations: ViolationBlock[] = [];
	const requiredDiagnostics: string[] = [];
	let advisoryViolations = 0;
	let advisoryDiagnostics = 0;
	let summary: Summary = null;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line.startsWith("violation[")) {
			const header = line.trimEnd();
			let condition = "";
			const next = lines[i + 1];
			// The condition line always follows the header; `suggestion:` only
			// appears after it, so a `  suggestion:` here means a truncated
			// block and is not consumed as a condition.
			if (next?.startsWith("  ") && !next.startsWith("  suggestion:")) {
				condition = next.trimEnd();
				i += 1;
			}
			violations.push({
				header,
				condition,
				raw: condition ? `${header}\n${condition}` : header,
			});
			continue;
		}
		if (line.startsWith("error[")) {
			requiredDiagnostics.push(line);
			continue;
		}
		if (line.startsWith("warning[")) {
			// Diagnostics render `warning[<rule>]: <msg>`; advisory violations
			// render `warning[<rule>] <check>: <path>`. The byte after `]`
			// disambiguates. Anything else counts as a violation so the
			// summary cross-check fails closed on format drift.
			const close = line.indexOf("]");
			if (close >= 0 && line[close + 1] === ":") {
				advisoryDiagnostics += 1;
			} else {
				advisoryViolations += 1;
			}
			continue;
		}
		if (line === SUMMARY_NONE) {
			summary = { kind: "none" };
			continue;
		}
		const match = SUMMARY_RE.exec(line);
		if (match) {
			summary = {
				kind: "counts",
				violations: Number(match[1]),
				diagnostics: Number(match[2]),
				warnings: match[3] === undefined ? null : Number(match[3]),
			};
		}
	}

	const totalViolations = violations.length + advisoryViolations;
	const totalDiagnostics = requiredDiagnostics.length + advisoryDiagnostics;
	let problem: string | null = null;
	if (summary === null) {
		problem = "missing terminal summary line (interrupted or infra-failed run)";
	} else if (summary.kind === "none") {
		if (totalViolations !== 0 || totalDiagnostics !== 0) {
			problem = `'${SUMMARY_NONE}' contradicts ${totalViolations} violation block(s) and ${totalDiagnostics} diagnostic block(s)`;
		}
	} else if (
		summary.violations !== totalViolations ||
		summary.diagnostics !== totalDiagnostics
	) {
		problem = `summary reports ${summary.violations} violation(s) and ${summary.diagnostics} diagnostic(s) but ${totalViolations} violation block(s) and ${totalDiagnostics} diagnostic block(s) were parsed`;
	} else if (
		summary.warnings !== null &&
		summary.warnings !== advisoryViolations + advisoryDiagnostics
	) {
		problem = `summary reports ${summary.warnings} warning(s) but ${advisoryViolations + advisoryDiagnostics} advisory block(s) were parsed`;
	}

	return {
		violations,
		requiredDiagnostics,
		advisoryViolations,
		advisoryDiagnostics,
		summary,
		complete: problem === null,
		problem,
	};
}

/** Ledger signature: header + condition with the newline escaped. */
function signature(block: ViolationBlock): string {
	return block.raw.replaceAll("\n", "\\n");
}

function ledgerLines(text: string): Set<string> {
	return new Set(
		text
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0),
	);
}

function git(args: readonly string[]): string | null {
	const result = spawnSync("git", [...args], {
		encoding: "utf8",
		maxBuffer: MAX_GIT_OUTPUT,
	});
	return result.status === 0 ? (result.stdout ?? "") : null;
}

function repoRoot(): string | null {
	const out = git(["rev-parse", "--show-toplevel"]);
	return out === null ? null : out.trim();
}

interface LedgerState {
	exists: boolean;
	lines: Set<string>;
}

/**
 * Ledger content at HEAD. `exists` distinguishes "no ledger committed yet"
 * (bootstrap allowed) from "ledger present". Returns null on git failure so
 * callers fail closed.
 */
function headLedger(root: string): LedgerState | null {
	// An unborn HEAD (initial commit) has no committed ledger; that is the
	// bootstrap case, not a git failure.
	const head = git(["-C", root, "rev-parse", "--verify", "--quiet", "HEAD"]);
	if (head === null) return { exists: false, lines: new Set() };
	const listed = git(["-C", root, "ls-tree", "HEAD", "--", BASELINE_REPO_PATH]);
	if (listed === null) return null;
	if (listed.trim().length === 0) return { exists: false, lines: new Set() };
	const text = git(["-C", root, "show", BASELINE_HEAD_SPEC]);
	if (text === null) return null;
	return { exists: true, lines: ledgerLines(text) };
}

/** Ledger content in the git index (what the in-flight commit records). */
function stagedLedger(root: string): LedgerState | null {
	const listed = git(["-C", root, "ls-files", "-s", "--", BASELINE_REPO_PATH]);
	if (listed === null) return null;
	if (listed.trim().length === 0) return { exists: false, lines: new Set() };
	const text = git(["-C", root, "show", BASELINE_INDEX_SPEC]);
	if (text === null) return null;
	return { exists: true, lines: ledgerLines(text) };
}

function worktreeLedger(root: string): Set<string> {
	const file = path.join(root, BASELINE_REPO_PATH);
	if (!existsSync(file)) return new Set();
	return ledgerLines(readFileSync(file, "utf8"));
}

interface RatchetVerdict {
	ok: boolean;
	problems: string[];
}

/**
 * Shrink-only check: every signature in the staged and working-tree ledgers
 * must already exist in the committed HEAD ledger. Before the first
 * committed ledger exists there is nothing to exceed, so introduction is
 * allowed (the whole file is new and reviewable).
 */
function evaluateRatchet(
	head: LedgerState,
	staged: Set<string>,
	worktree: Set<string>,
): RatchetVerdict {
	if (!head.exists) return { ok: true, problems: [] };
	const problems: string[] = [];
	const stagedExtra = [...staged].filter((s) => !head.lines.has(s));
	const worktreeExtra = [...worktree].filter((s) => !head.lines.has(s));
	const describe = (entries: string[]) =>
		entries.slice(0, 5).join("; ") +
		(entries.length > 5 ? `; ... and ${entries.length - 5} more` : "");
	if (stagedExtra.length > 0) {
		problems.push(
			`staged ${BASELINE_REPO_PATH} expands the committed baseline with ` +
				`${stagedExtra.length} new signature(s): ${describe(stagedExtra)}`,
		);
	}
	if (worktreeExtra.length > 0) {
		problems.push(
			`working-tree ${BASELINE_REPO_PATH} expands the committed baseline ` +
				`with ${worktreeExtra.length} new signature(s): ${describe(worktreeExtra)}`,
		);
	}
	return { ok: problems.length === 0, problems };
}

function fail(message: string): never {
	console.error(`guard: ${message}`);
	process.exit(1);
}

async function filter(exitCodeArg: string | undefined) {
	const exitCode = Number(exitCodeArg);
	if (!Number.isInteger(exitCode)) {
		fail("usage: builtin-baseline.ts filter <guard-exit-code> < guard-output");
	}
	const input = await Bun.stdin.text();
	const report = parseGuardOutput(input);

	// Only a normally completed run with blocking findings reaches this
	// stage: exit 1 plus a consistent summary. Early infra failures also
	// exit 1 but print no report, and usage errors exit 2 — both rejected.
	if (exitCode !== 1) {
		fail(
			`guard exited ${exitCode}; the builtin baseline only filters a ` +
				"normally completed run (exit 1)",
		);
	}
	if (!report.complete) {
		fail(
			`guard output failed completion verification: ${report.problem}; ` +
				"refusing to evaluate a partial or inconsistent run",
		);
	}
	if (report.requiredDiagnostics.length > 0) {
		console.error(
			"guard: required diagnostic(s) present; builtin baseline cannot suppress them:",
		);
		for (const d of report.requiredDiagnostics) console.error(`  ${d}`);
		process.exit(1);
	}
	if (report.violations.length === 0) {
		fail(
			"guard exited 1 without violation blocks (infra or usage error); failing closed.",
		);
	}

	const root = repoRoot();
	if (root === null) fail("not inside a git worktree; failing closed.");
	const head = headLedger(root);
	const staged = stagedLedger(root);
	if (head === null || staged === null) {
		fail("could not read baseline ledger state from git; failing closed.");
	}

	const ratchet = evaluateRatchet(head, staged.lines, worktreeLedger(root));
	if (!ratchet.ok) {
		fail(
			`baseline ratchet violated; ${BASELINE_REPO_PATH} may only shrink:\n` +
				ratchet.problems.map((p) => `  ${p}`).join("\n"),
		);
	}

	const known = staged.lines;
	const fresh = report.violations.filter((v) => !known.has(signature(v)));
	if (fresh.length > 0) {
		console.error(
			`guard: ${fresh.length} new violation(s) not in the staged ${BASELINE_REPO_PATH}:`,
		);
		for (const v of fresh) console.error(v.raw);
		console.error(
			"guard: fix the violations, or pay down existing ones and regenerate " +
				`the ledger with \`bun scripts/git-hooks/builtin-baseline.ts snapshot\`.`,
		);
		process.exit(1);
	}
	console.log(
		`guard: ${report.violations.length} violation(s) all covered by the ` +
			`staged ${BASELINE_REPO_PATH}; new-violation gate passed.`,
	);
}

function snapshot() {
	const guardBin = process.env.GUARD_BIN ?? "guard";
	const result = spawnSync(guardBin, ["check"], {
		encoding: "utf8",
		env: {
			...process.env,
			GUARD_INVOCATION_SOURCE: "builtin-baseline-snapshot",
		},
		maxBuffer: MAX_GIT_OUTPUT,
	});
	if (result.error) {
		fail(`guard check failed to run: ${result.error.message}`);
	}
	// Snapshot accepts a clean run (exit 0, empty ledger) or a completed
	// blocking run (exit 1). Anything else is abnormal.
	if (result.status !== 0 && result.status !== 1) {
		fail(
			`guard check exited ${result.status}; refusing to snapshot ` +
				`an abnormally terminated run.\n${result.stderr ?? ""}`,
		);
	}
	const report = parseGuardOutput(result.stdout ?? "");
	if (!report.complete) {
		fail(
			`guard output failed completion verification: ${report.problem}; ` +
				"refusing to snapshot a partial or inconsistent run",
		);
	}
	if (report.requiredDiagnostics.length > 0) {
		console.error(
			"guard: required diagnostic(s) present; refusing to snapshot:",
		);
		for (const d of report.requiredDiagnostics) console.error(`  ${d}`);
		process.exit(1);
	}

	const sigs = [...new Set(report.violations.map(signature))].sort();
	const root = repoRoot();
	if (root === null) fail("not inside a git worktree.");
	const head = headLedger(root);
	if (head === null) fail("could not read baseline ledger state from git.");

	if (head.exists) {
		const fresh = sigs.filter((s) => !head.lines.has(s));
		if (fresh.length > 0) {
			console.error(
				`refusing to expand ${BASELINE_REPO_PATH}: ${fresh.length} ` +
					"signature(s) are not in the committed ledger:",
			);
			for (const s of fresh.slice(0, 20)) console.error(`  ${s}`);
			if (fresh.length > 20) {
				console.error(`  ... and ${fresh.length - 20} more`);
			}
			console.error(
				"the ledger may only shrink or stay equal; fix the violations " +
					"instead of recording them.",
			);
			process.exit(1);
		}
	}

	const target = path.join(root, BASELINE_REPO_PATH);
	writeFileSync(target, `${sigs.join("\n")}\n`);
	console.log(
		`wrote ${sigs.length} violation signature(s) to ${BASELINE_REPO_PATH} ` +
			`(from ${report.violations.length} violation block(s)); ` +
			"shrink-only ratchet verified against HEAD.",
	);
}

const mode = process.argv[2];
if (mode === "snapshot") {
	snapshot();
} else if (mode === "filter") {
	await filter(process.argv[3]);
} else {
	console.error(
		"usage: builtin-baseline.ts <snapshot|filter <guard-exit-code>>",
	);
	process.exit(2);
}
