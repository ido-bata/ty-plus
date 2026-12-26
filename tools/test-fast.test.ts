import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "tools", "test-fast.sh");

const run = (
	script: string,
	env: NodeJS.ProcessEnv = {},
): { status: number | null; output: string } => {
	const res = spawnSync("bash", [script], {
		cwd: ROOT,
		encoding: "utf8",
		env: { ...process.env, ...env },
	});
	return {
		status: res.status,
		output: `${res.stdout ?? ""}${res.stderr ?? ""}`,
	};
};

const stage = (mutate?: (src: string) => string): string => {
	const dir = path.join(
		tmpdir(),
		`test-fast-${process.pid}-${Math.random().toString(36).slice(2)}`,
	);
	mkdirSync(dir, { recursive: true });
	const src = readFileSync(SCRIPT, "utf8");
	const out = path.join(dir, "test-fast.sh");
	writeFileSync(out, mutate ? mutate(src) : src);
	return out;
};

const fakeBin = (name: string, body: string): string => {
	const dir = path.join(
		tmpdir(),
		`test-fast-bin-${process.pid}-${Math.random().toString(36).slice(2)}`,
	);
	mkdirSync(dir, { recursive: true });
	const file = path.join(dir, name);
	writeFileSync(file, `#!/bin/bash\n${body}\n`);
	chmodSync(file, 0o755);
	return dir;
};

describe("tools/test-fast.sh failure contract", () => {
	it("rejects a curated pattern that does not exist", () => {
		const script = stage((src) =>
			src.replace(
				'  "tools/sign-zxp.test.ts"\n)',
				'  "tools/sign-zxp.test.ts"\n  "no/such/file.test.ts"\n)',
			),
		);
		const { status, output } = run(script);
		expect(status).toBe(1);
		expect(output).toContain("MISSING: no/such/file.test.ts");
		expect(output).toContain("do not exist");
	});

	it("propagates a non-zero vitest exit (test failure / zero matches)", () => {
		const bunDir = fakeBin("bun", "echo 'No test files found' >&2; exit 1");
		const script = stage();
		const { status, output } = run(script, {
			PATH: `${bunDir}:${process.env.PATH}`,
		});
		expect(status).toBe(1);
		expect(output).toContain("vitest exit: 1");
	});

	it("refuses an empty test plan instead of running unfiltered vitest", () => {
		const script = stage((src) =>
			src.replace(")\n\n# An empty plan", ")\nPATTERNS=()\n\n# An empty plan"),
		);
		const bunDir = fakeBin("bun", "echo 'vitest was invoked' >&2; exit 0");
		const { status, output } = run(script, {
			PATH: `${bunDir}:${process.env.PATH}`,
		});
		expect(status).toBe(1);
		expect(output).toContain("empty test plan");
		expect(output).not.toContain("vitest was invoked");
	});

	it("rejects a hung run via the timeout bound", () => {
		const timeoutDir = fakeBin("timeout", "exit 124");
		const script = stage();
		const { status } = run(script, {
			PATH: `${timeoutDir}:${process.env.PATH}`,
		});
		expect(status).toBe(124);
	});
});
