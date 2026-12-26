import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SCRIPT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"preview-smoke.sh",
);

const stubDir = (files: Record<string, string>): string => {
	const dir = path.join(
		tmpdir(),
		`web-smoke-bin-${process.pid}-${Math.random().toString(36).slice(2)}`,
	);
	mkdirSync(dir, { recursive: true });
	for (const [name, body] of Object.entries(files)) {
		const file = path.join(dir, name);
		writeFileSync(file, `#!/bin/bash\n${body}\n`);
		chmodSync(file, 0o755);
	}
	return dir;
};

// `npm` pretends to be the preview server; `curl` answers every probe with
// HTTP 200 so the smoke reaches its cleanup path without a real server.
const happyPath = (): string =>
	`${stubDir({ npm: "exec sleep 300", curl: "echo 200; exit 0" })}:${process.env.PATH}`;

const runSmoke = (
	env: Record<string, string>,
): { status: number | null; output: string } => {
	const res = spawnSync(
		"bash",
		[SCRIPT, "4173", "/tmp/ty-plus-web-smoke-test.log"],
		{
			encoding: "utf8",
			env: { ...process.env, ...env },
			timeout: 30_000,
		},
	);
	return {
		status: res.status,
		output: `${res.stdout ?? ""}${res.stderr ?? ""}`,
	};
};

// A live sleeper pid that outlives the spawning bash. stdio is detached so
// spawnSync does not wait on the orphaned sleep's inherited pipes.
const livePid = (): string =>
	spawnSync("bash", ["-c", "sleep 300 </dev/null >/dev/null 2>&1 & echo $!"], {
		encoding: "utf8",
	}).stdout.trim();

describe("web-preview-smoke.sh cleanup contract", () => {
	it("passes and stops a live preview server", () => {
		const { status } = runSmoke({ PATH: happyPath() });
		expect(status).toBe(0);
	});

	it("treats an already-exited server as normal", () => {
		const dead = spawnSync(
			"bash",
			["-c", "sleep 0.05 & p=$!; wait $p; echo $p"],
			{ encoding: "utf8" },
		).stdout.trim();
		const { status } = runSmoke({
			PATH: `${stubDir({ curl: "echo 200; exit 0" })}:${process.env.PATH}`,
			TY_PLUS_SMOKE_PID: dead,
		});
		expect(status).toBe(0);
	});

	it("fails non-zero when a live server cannot be killed", () => {
		const live = livePid();
		const killStub = stubDir({
			"kill-fail": 'if [ "$1" = "-0" ]; then exit 0; else exit 1; fi',
		});
		const res = spawnSync(
			"bash",
			[
				"-c",
				`source "${SCRIPT}"; preview_pid=${live}; ` +
					`kill_cmd=${killStub}/kill-fail cleanup_preview`,
			],
			{ encoding: "utf8" },
		);
		expect(res.status).toBe(1);
		expect(`${res.stdout}${res.stderr}`).toContain(
			"Failed to stop vite preview",
		);
		spawnSync("bash", ["-c", `kill ${live} 2>/dev/null`]);
	});

	it("keeps a smoke failure non-zero even when cleanup also fails", () => {
		const killStub = stubDir({
			"kill-fail": 'if [ "$1" = "-0" ]; then exit 0; else exit 1; fi',
		});
		const res = spawnSync(
			"bash",
			[
				"-c",
				`source "${SCRIPT}"; preview_pid=1; trap cleanup_preview EXIT; exit 3`,
			],
			{
				encoding: "utf8",
				env: { ...process.env, TY_PLUS_SMOKE_KILL: `${killStub}/kill-fail` },
			},
		);
		// The original failure must not be masked to success; the cleanup
		// failure is reported and the run stays non-zero.
		expect(res.status).not.toBe(0);
		expect(`${res.stdout}${res.stderr}`).toContain(
			"Failed to stop vite preview",
		);
	});
});
