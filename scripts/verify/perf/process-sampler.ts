#!/usr/bin/env bun
/**
 * CEP/AE process resource sampler for the #892 runtime program.
 *
 * Streams per-interval process metrics from the AE host over a single SSH
 * session (Windows devnode) or locally (macOS), writing JSONL samples plus a
 * summary. Used for before/after comparison of the CEPHtmlEngine crash and
 * CPU/memory work — the harness load is separated by running the sampler
 * independently of the e2e driver.
 *
 * Usage:
 *   bun scripts/verify/perf/process-sampler.ts --host device-windows \
 *     --out samples.jsonl --interval-ms 5000 [--duration-sec 600]
 *
 *   bun scripts/verify/perf/process-sampler.ts --host local-macos \
 *     --out samples.jsonl --interval-ms 5000
 *
 * Process names sampled: AfterFX, aerender, CEPHtmlEngine, dynamiclinkmanager,
 * crashpad_handler, AdobeCrashReport, TeamProjectsLocalHub.
 *
 * Windows emits one aggregate JSON object per interval (processes grouped by
 * name); macOS emits one JSON object per process per interval. Both are valid
 * JSONL — aggregate downstream before comparing.
 */

import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const PROCESS_NAMES = [
	"AfterFX",
	"aerender",
	"CEPHtmlEngine",
	"dynamiclinkmanager",
	"crashpad_handler",
	"AdobeCrashReport",
	"TeamProjectsLocalHub",
] as const;

type Args = {
	host: string;
	out: string;
	intervalMs: number;
	durationSec: number | null;
};

const usage = (): never => {
	console.error(
		"usage: process-sampler.ts --host <ssh-alias|local-macos> --out <file.jsonl> [--interval-ms N] [--duration-sec N]",
	);
	process.exit(2);
};

const parseArgs = (): Args => {
	const argv = process.argv.slice(2);
	const get = (flag: string): string | null => {
		const i = argv.indexOf(flag);
		if (i < 0) return null;
		const value = argv[i + 1];
		if (value === null || value === undefined || value.startsWith("--"))
			usage();
		return value;
	};
	const positive = (
		raw: string | null,
		fallback: number | null,
	): number | null => {
		if (raw === null || raw === undefined) return fallback;
		const n = Number(raw);
		if (!Number.isFinite(n) || n <= 0) usage();
		return n;
	};
	const host = get("--host");
	const out = get("--out");
	if (
		host === null ||
		host === undefined ||
		host.length === 0 ||
		out === null ||
		out === undefined ||
		out.length === 0
	) {
		usage();
	}
	return {
		host: host as string,
		out: out as string,
		intervalMs: positive(get("--interval-ms"), 5000) ?? 5000,
		durationSec: positive(get("--duration-sec"), null),
	};
};

/** PowerShell one-liner emitting one JSON object per interval on stdout. */
const buildRemoteScript = (intervalMs: number, names: readonly string[]) => {
	const nameList = names.map((n) => `'${n}'`).join(",");
	return [
		`$names = @(${nameList})`,
		`$prevCpu = @{}; $prevTime = $null`,
		`while ($true) {`,
		`  $now = Get-Date`,
		`  $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object { $names -contains $_.Name }`,
		`  $byName = @{}; $totalWs = 0; $totalCpu = 0.0`,
		`  foreach ($p in $procs) {`,
		`    $n = $p.Name; $ws = [math]::Round($p.WorkingSet64/1MB,1)`,
		`    $cpu = [math]::Round($p.CPU,2)`,
		`    if (-not $byName.ContainsKey($n)) { $byName[$n] = @{count=0;wsMB=0.0;cpuSec=0.0;pids=@()} }`,
		`    $byName[$n].count++; $byName[$n].wsMB += $ws; $byName[$n].cpuSec += $cpu; $byName[$n].pids += $p.Id`,
		`    $totalWs += $ws; $totalCpu += $cpu`,
		`  }`,
		`  $namesOut = @()`,
		`  foreach ($k in $byName.Keys) { $namesOut += [pscustomobject]@{name=$k; count=$byName[$k].count; wsMB=[math]::Round($byName[$k].wsMB,1); cpuSec=[math]::Round($byName[$k].cpuSec,2); pids=$byName[$k].pids} }`,
		`  $obj = [pscustomobject]@{ts=$now.ToString('o'); intervalMs=${intervalMs}; totalWsMB=[math]::Round($totalWs,1); totalCpuSec=[math]::Round($totalCpu,2); processes=$namesOut}`,
		`  $obj | ConvertTo-Json -Compress -Depth 4`,
		`  Start-Sleep -Milliseconds ${intervalMs}`,
		`}`,
	].join("\n");
};

const main = async (): Promise<void> => {
	const args = parseArgs();
	mkdirSync(dirname(args.out), { recursive: true });
	const out = createWriteStream(args.out, { flags: "a" });
	let linesWritten = 0;

	let child: ReturnType<typeof spawn>;
	if (args.host === "local-macos") {
		// Local sampler: one JSON line per sampled process per interval.
		// macOS `ps` TIME column is [[dd-]hh:]mm:ss[.cc] — kept verbatim.
		const script = [
			`while true; do`,
			`  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)`,
			`  ps -axo pid=,rss=,time=,comm= | while read -r pid rss cputime comm; do`,
			`    case "$comm" in`,
			`      *AfterFX*|*After*Effects*|*aerender*|*CEPHtmlEngine*|*dynamiclinkmanager*|*crashpad_handler*|*AdobeCrashReport*|*TeamProjectsLocalHub*) ;;`,
			`      *) continue ;;`,
			`    esac`,
			`    name=$(basename "$comm")`,
			`    rssmb=$(echo "$rss" | awk '{printf "%.1f", $1/1024}')`,
			// `path` keeps the full comm so reports can separate same-named
			// processes across AE installs/versions (e.g. two AE2027 instances
			// or AE2026 co-tenants all report name="After Effects").
			`    printf '{"ts":"%s","name":"%s","path":"%s","pid":%s,"rssMB":%s,"cpu":"%s"}\\n' "$ts" "$name" "$comm" "$pid" "$rssmb" "$cputime"`,
			`  done`,
			`  sleep $(echo "${args.intervalMs}/1000" | bc -l)`,
			`done`,
		].join("\n");
		child = spawn("bash", ["-c", script], {
			stdio: ["ignore", "pipe", "inherit"],
		});
	} else {
		const script = buildRemoteScript(args.intervalMs, PROCESS_NAMES);
		const encoded = Buffer.from(script, "utf16le").toString("base64");
		child = spawn(
			"ssh",
			[
				"-o",
				"ConnectTimeout=30",
				args.host,
				"powershell",
				"-NoProfile",
				"-EncodedCommand",
				encoded,
			],
			{ stdio: ["ignore", "pipe", "inherit"] },
		);
	}

	let buffer = "";
	const startedAt = Date.now();
	let stopping = false;
	let durationTimer: ReturnType<typeof setTimeout> | null = null;

	const finish = (code: number): void => {
		if (stopping) return;
		stopping = true;
		if (durationTimer) clearTimeout(durationTimer);
		child.kill("SIGTERM");
		// Drain any complete line still buffered, then close the output once
		// the stream reports all queued writes flushed.
		const flush = buffer.trim();
		buffer = "";
		if (flush.startsWith("{")) {
			try {
				JSON.parse(flush);
				out.write(`${flush}\n`);
				linesWritten++;
			} catch {
				/* skip */
			}
		}
		out.end(() => process.exit(code));
	};

	out.on("error", (err) => {
		console.error(`sampler output failed: ${err.message}`);
		finish(1);
	});

	child.stdout?.on("data", (chunk: Buffer) => {
		buffer += chunk.toString("utf8");
		let idx = buffer.indexOf("\n");
		while (idx >= 0) {
			const line = buffer.slice(0, idx).trim();
			buffer = buffer.slice(idx + 1);
			idx = buffer.indexOf("\n");
			if (!line.startsWith("{")) continue;
			try {
				JSON.parse(line); // validate before writing
				out.write(`${line}\n`);
				linesWritten++;
			} catch {
				/* skip non-JSON noise */
			}
		}
	});

	child.on("error", (err) => {
		console.error(`sampler child failed: ${err.message}`);
		finish(1);
	});
	child.on("close", (code) => {
		if (!stopping) {
			// A clean exit that produced zero samples means the remote side
			// never started sampling — that is a failed collection, not a
			// successful empty run.
			const effective = code === 0 && linesWritten === 0 ? 1 : code;
			console.error(
				`sampler child exited early (code=${code}, samples=${linesWritten})`,
			);
			finish(effective === 0 ? 0 : 1);
		}
	});
	process.on("SIGINT", () => finish(0));
	process.on("SIGTERM", () => finish(0));

	if (args.durationSec !== null && args.durationSec !== undefined) {
		durationTimer = setTimeout(() => finish(0), args.durationSec * 1000);
	}
	console.error(
		`sampling ${args.host} -> ${args.out} every ${args.intervalMs}ms${args.durationSec ? ` for ${args.durationSec}s` : ""}`,
	);
	void startedAt;
};

await main();
