import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Contract tests for the built-in violation baseline ratchet (#1015).
 *
 * Each case builds a throwaway git repository with a committed
 * `.guard/builtin-baseline.txt`, then drives
 * `scripts/git-hooks/builtin-baseline.ts` exactly the way the pre-commit
 * hook does: `filter <guard-exit-code>` on captured `guard check` output,
 * and `snapshot` against a fake `guard` binary. The global guard shim is
 * disabled inside the fixture repos so `git commit` stays cheap.
 */

const SCRIPT = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	"builtin-baseline.ts",
);
const LEDGER = ".guard/builtin-baseline.txt";

const V1_HEADER = "violation[test/rule-a] test.check-a: some/path";
const V1_CONDITION = "a known condition";
const V1_SIGNATURE = `${V1_HEADER}\\n  ${V1_CONDITION}`;

const V2_HEADER = "violation[test/rule-b] test.check-b: other/path";
const V2_CONDITION = "another known condition";
const V2_SIGNATURE = `${V2_HEADER}\\n  ${V2_CONDITION}`;

const V3_HEADER = "violation[test/rule-c] test.check-c: new/path";
const V3_CONDITION = "a brand new condition";
const V3_SIGNATURE = `${V3_HEADER}\\n  ${V3_CONDITION}`;

function violationBlock(header: string, condition: string): string {
	return `${header}\n  ${condition}\n  suggestion: advisory only`;
}

function guardOutput(
	blocks: readonly string[],
	summary = `guard: ${blocks.length} violation(s), 0 diagnostic(s)`,
): string {
	return `${blocks.join("\n")}\n${summary}\n`;
}

function makeRepo(ledgerLines: readonly string[]): string {
	const dir = mkdtempSync(path.join(tmpdir(), "guard-baseline-"));
	mkdirSync(path.join(dir, ".no-hooks"), { recursive: true });
	const git = (args: readonly string[]) =>
		spawnSync("git", [...args], { cwd: dir, encoding: "utf8" });
	git(["init", "-q"]);
	git(["config", "user.email", "fixture@example.com"]);
	git(["config", "user.name", "fixture"]);
	// Disable the global guard hook shim inside the fixture repository.
	git(["config", "core.hooksPath", path.join(dir, ".no-hooks")]);
	mkdirSync(path.join(dir, ".guard"), { recursive: true });
	writeFileSync(
		path.join(dir, LEDGER),
		ledgerLines.length > 0 ? `${ledgerLines.join("\n")}\n` : "",
	);
	git(["add", "-A"]);
	git(["commit", "-qm", "init"]);
	return dir;
}

function runFilter(
	repo: string,
	exitCode: number,
	input: string,
): { status: number | null; stdout: string; stderr: string } {
	const result = spawnSync("bun", [SCRIPT, "filter", String(exitCode)], {
		cwd: repo,
		input,
		encoding: "utf8",
	});
	return {
		status: result.status,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
	};
}

function writeLedger(repo: string, lines: readonly string[]): void {
	writeFileSync(
		path.join(repo, LEDGER),
		lines.length > 0 ? `${lines.join("\n")}\n` : "",
	);
}

function gitIn(repo: string, args: readonly string[]) {
	return spawnSync("git", [...args], { cwd: repo, encoding: "utf8" });
}

function makeFakeGuard(repo: string, body: string, exitCode: number): string {
	const file = path.join(repo, "fake-guard.sh");
	writeFileSync(
		file,
		`#!/bin/sh\ncat <<'GUARD_EOF'\n${body}GUARD_EOF\nexit ${exitCode}\n`,
	);
	chmodSync(file, 0o755);
	return file;
}

function runSnapshot(
	repo: string,
	guardBin: string,
): { status: number | null; stdout: string; stderr: string } {
	const result = spawnSync("bun", [SCRIPT, "snapshot"], {
		cwd: repo,
		encoding: "utf8",
		env: { ...process.env, GUARD_BIN: guardBin },
	});
	return {
		status: result.status,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
	};
}

const V1_OUTPUT = guardOutput([violationBlock(V1_HEADER, V1_CONDITION)]);

describe("builtin-baseline filter", () => {
	it("passes a normal commit: known violations, exit 1, consistent summary", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const result = runFilter(repo, 1, V1_OUTPUT);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout).toContain("new-violation gate passed");
	});

	it("rejects a new violation that is not in the ledger", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const output = guardOutput(
			[
				violationBlock(V1_HEADER, V1_CONDITION),
				violationBlock(V3_HEADER, V3_CONDITION),
			],
			"guard: 2 violation(s), 0 diagnostic(s)",
		);
		const result = runFilter(repo, 1, output);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(V3_HEADER);
	});

	it("rejects an unstaged working-tree ledger expansion", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		// Expand the ledger on disk only; the index still matches HEAD.
		writeLedger(repo, [V1_SIGNATURE, V3_SIGNATURE]);
		const result = runFilter(repo, 1, V1_OUTPUT);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("working-tree");
		expect(result.stderr).toContain("expands the committed baseline");
	});

	it("rejects a staged ledger expansion", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		writeLedger(repo, [V1_SIGNATURE, V3_SIGNATURE]);
		gitIn(repo, ["add", LEDGER]);
		const result = runFilter(repo, 1, V1_OUTPUT);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("staged");
	});

	it("accepts a staged shrink when the fixed violations are gone", () => {
		const repo = makeRepo([V1_SIGNATURE, V2_SIGNATURE]);
		// V2 was paid down: ledger shrinks to V1 and only V1 remains.
		writeLedger(repo, [V1_SIGNATURE]);
		gitIn(repo, ["add", LEDGER]);
		const result = runFilter(repo, 1, V1_OUTPUT);
		expect(result.status).toBe(0);
	});

	it("rejects guard exit codes other than 1", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		for (const code of [0, 2, 101]) {
			const result = runFilter(repo, code, V1_OUTPUT);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain(`exited ${code}`);
		}
	});

	it("rejects truncated output with no terminal summary", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const truncated = `${V1_HEADER}\n  ${V1_CONDITION}\n`;
		const result = runFilter(repo, 1, truncated);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("completion verification");
	});

	it("rejects output whose summary counts do not match the blocks", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const inconsistent = guardOutput(
			[violationBlock(V1_HEADER, V1_CONDITION)],
			"guard: 2 violation(s), 0 diagnostic(s)",
		);
		const result = runFilter(repo, 1, inconsistent);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("completion verification");
	});

	it("rejects required error[ diagnostics even when all violations are known", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const output =
			`${violationBlock(V1_HEADER, V1_CONDITION)}\n` +
			"error[test/infra] test.adapter: cargo metadata failed\n" +
			"guard: 1 violation(s), 1 diagnostic(s)\n";
		const result = runFilter(repo, 1, output);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("required diagnostic");
	});

	it("rejects exit 1 with a clean 'no violations' report", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const result = runFilter(repo, 1, "guard: no violations\n");
		expect(result.status).toBe(1);
	});

	it("tolerates advisory warnings when counts stay consistent", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const output =
			`${violationBlock(V1_HEADER, V1_CONDITION)}\n` +
			"warning[test/adv] test.check: adv/path\n  advisory condition\n" +
			"warning[test/adv-diag]: advisory diagnostic\n" +
			// Summary counts include advisory blocks: 1 required + 1 advisory
			// violation, 1 advisory diagnostic, 2 warnings total.
			"guard: 2 violation(s), 1 diagnostic(s), 2 warning(s)\n";
		const result = runFilter(repo, 1, output);
		expect(result.status).toBe(0);
	});
});

describe("builtin-baseline snapshot", () => {
	it("refuses to write signatures missing from the committed ledger", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const guard = makeFakeGuard(
			repo,
			`${violationBlock(V1_HEADER, V1_CONDITION)}\n${violationBlock(V3_HEADER, V3_CONDITION)}\nguard: 2 violation(s), 0 diagnostic(s)\n`,
			1,
		);
		const before = readFileSync(path.join(repo, LEDGER), "utf8");
		const result = runSnapshot(repo, guard);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("refusing to expand");
		expect(readFileSync(path.join(repo, LEDGER), "utf8")).toBe(before);
	});

	it("shrinks the ledger after violations are paid down", () => {
		const repo = makeRepo([V1_SIGNATURE, V2_SIGNATURE]);
		const guard = makeFakeGuard(
			repo,
			`${violationBlock(V1_HEADER, V1_CONDITION)}\nguard: 1 violation(s), 0 diagnostic(s)\n`,
			1,
		);
		const result = runSnapshot(repo, guard);
		expect(result.status).toBe(0);
		expect(readFileSync(path.join(repo, LEDGER), "utf8")).toBe(
			`${V1_SIGNATURE}\n`,
		);
	});

	it("rejects an abnormally terminated guard run", () => {
		const repo = makeRepo([V1_SIGNATURE]);
		const guard = makeFakeGuard(repo, "", 101);
		const result = runSnapshot(repo, guard);
		expect(result.status).toBe(1);
	});
});
