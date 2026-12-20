#!/usr/bin/env bun
/**
 * Repo-side baseline for guard's built-in (non-adapter) rules.
 *
 * `.guard/baseline.json` only suppresses external adapter findings; built-in
 * structural checks can never be baselined by guard itself, and a repository
 * cannot weaken the user-level rule catalog. Until the remaining built-in
 * debt is paid down under #980, this ledger records the violation set that
 * existed when the hook started enforcing "new violations only" semantics:
 * the pre-commit hook fails closed on any `violation[` block whose signature
 * is not listed in `.guard/builtin-baseline.txt`, and always fails on
 * required `error[` diagnostics (infra failures are never suppressed).
 *
 * Signature = the violation header line plus its condition line, with
 * trailing whitespace trimmed. `suggestion:` lines are advisory and excluded,
 * so suggestion churn does not invalidate the ledger.
 *
 * Run:    `bun scripts/git-hooks/builtin-baseline.ts snapshot`
 *         (re-runs `guard check` and rewrites the ledger; use after paying
 *         down violations so the ledger shrinks)
 * Filter: `guard check | bun scripts/git-hooks/builtin-baseline.ts filter`
 *         (exit 0 only when every blocking violation is already ledgered)
 */

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const BASELINE_PATH = ".guard/builtin-baseline.txt";

interface ViolationBlock {
	header: string;
	condition: string;
	raw: string;
}

/** Parse guard check output into violation blocks and flag required errors. */
function parseOutput(output: string): {
	violations: ViolationBlock[];
	requiredErrors: string[];
} {
	const lines = output.split("\n");
	const violations: ViolationBlock[] = [];
	const requiredErrors: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		if (line.startsWith("error[")) {
			requiredErrors.push(line);
			continue;
		}
		if (!line.startsWith("violation[")) continue;
		const condition =
			i + 1 < lines.length && lines[i + 1].startsWith("  ")
				? lines[i + 1].trimEnd()
				: "";
		violations.push({
			header: line.trimEnd(),
			condition,
			raw: condition ? `${line.trimEnd()}\n${condition}` : line.trimEnd(),
		});
		i += condition ? 1 : 0;
	}
	return { violations, requiredErrors };
}

function signature(block: ViolationBlock): string {
	return block.raw.replaceAll("\n", "\\n");
}

function readBaseline(): Set<string> {
	try {
		return new Set(
			readFileSync(BASELINE_PATH, "utf8")
				.split("\n")
				.map((l) => l.trimEnd())
				.filter((l) => l.length > 0),
		);
	} catch {
		return new Set();
	}
}

function snapshot() {
	const guardBin = process.env.GUARD_BIN ?? "guard";
	const result = spawnSync(guardBin, ["check"], {
		encoding: "utf8",
		env: {
			...process.env,
			GUARD_INVOCATION_SOURCE: "builtin-baseline-snapshot",
		},
		maxBuffer: 64 * 1024 * 1024,
	});
	const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
	if (result.error) {
		console.error(`guard check failed to run: ${result.error.message}`);
		process.exit(1);
	}
	const { violations } = parseOutput(output);
	const sigs = [...new Set(violations.map(signature))].sort();
	writeFileSync(BASELINE_PATH, `${sigs.join("\n")}\n`);
	console.log(
		`wrote ${sigs.length} violation signature(s) to ${BASELINE_PATH} ` +
			`(from ${violations.length} violation block(s))`,
	);
}

async function filter() {
	const input = await Bun.stdin.text();
	const { violations, requiredErrors } = parseOutput(input);
	const known = readBaseline();
	const fresh = violations.filter((v) => !known.has(signature(v)));

	if (requiredErrors.length > 0) {
		console.error(
			"guard: required diagnostic(s) present; builtin baseline cannot suppress them:",
		);
		for (const e of requiredErrors) console.error(`  ${e}`);
		process.exit(1);
	}
	if (violations.length === 0) {
		console.error(
			"guard: check failed without violation blocks (infra or usage error); failing closed.",
		);
		process.exit(1);
	}
	if (fresh.length > 0) {
		console.error(
			`guard: ${fresh.length} new violation(s) not in ${BASELINE_PATH}:`,
		);
		for (const v of fresh) console.error(v.raw);
		console.error(
			"guard: fix the violations, or pay down existing ones and regenerate the ledger with " +
				"`bun scripts/git-hooks/builtin-baseline.ts snapshot`.",
		);
		process.exit(1);
	}
	console.log(
		`guard: ${violations.length} violation(s) all covered by ${BASELINE_PATH}; ` +
			"new-violation gate passed.",
	);
}

const mode = process.argv[2];
if (mode === "snapshot") {
	snapshot();
} else if (mode === "filter") {
	await filter();
} else {
	console.error("usage: builtin-baseline.ts <snapshot|filter>");
	process.exit(2);
}
