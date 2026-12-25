/**
 * Native host dialog dismissal for E2E runs.
 *
 * Some destructive preset operations route through a synchronous ExtendScript
 * `confirm()` (see src/management/preset/requests/delete-confirm.ts). While that modal
 * is up, every CDP `Runtime.evaluate` against the panel times out, which
 * turns the rest of a suite into BLOCKED. The dialog is a plain macOS/Windows
 * app modal, so the runner dismisses it through OS-level UI automation —
 * CDP cannot reach it.
 *
 * macOS dismisses through System Events; Windows walks the AE process's
 * top-level windows with Win32 `SendMessage(BM_CLICK)` — executed inside
 * the interactive session via a scheduled task, because an ssh-launched
 * runner sits in session 0 where `EnumWindows` cannot see session-1
 * windows at all.
 * On other platforms the helper reports `dismissed: false` and callers
 * keep the documented manual step.
 */
import { execFile } from "node:child_process";
import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { type Cdp, connect } from "../cdp";
import type { E2EContext } from "../ctx";

const execFileAsync = promisify(execFile);

/** Buttons ExtendScript `confirm()` can show, localized (EN + JA). */
const CANCEL_BUTTONS = ["No", "Cancel", "キャンセル", "いいえ"];
const OK_BUTTONS = ["Yes", "OK", "はい"];

const osascript = async (source: string): Promise<string> => {
	const { stdout } = await execFileAsync("osascript", ["-e", source], {
		timeout: 15_000,
	});
	return stdout.trim();
};

/**
 * Resolve the `.app` bundle that hosts the live panels from the real
 * managed root (`<supportRoot>/ty-plus`, possibly nested one level deeper).
 */
const aeAppPathForManagedRoot = async (
	realManagedRoot: string,
): Promise<string | undefined> => {
	let dir = path.dirname(realManagedRoot);
	for (let depth = 0; depth < 3; depth++) {
		try {
			const entries = await readdir(dir);
			const app = entries.find(
				(name) => name.endsWith(".app") && /^Adobe After Effects \d/.test(name),
			);
			if (app) return path.join(dir, app);
		} catch {
			// keep walking up
		}
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return undefined;
};

const aePidForApp = async (appPath: string): Promise<number | undefined> => {
	try {
		// Match the main executable only — helper processes (crashpad_handler,
		// dynamiclinkmanager) also live under the .app bundle and would be
		// returned first by a bare app-path match.
		const { stdout } = await execFileAsync(
			"pgrep",
			["-f", `${appPath}/Contents/MacOS/After Effects`],
			{ timeout: 10_000 },
		);
		const pid = Number.parseInt(stdout.trim().split("\n")[0] ?? "", 10);
		return Number.isFinite(pid) ? pid : undefined;
	} catch {
		return undefined;
	}
};

const clickDialogButton = async (
	pid: number,
	buttonNames: string[],
): Promise<string | undefined> => {
	const names = buttonNames.map((n) => `"${n}"`).join(", ");
	const source = `
		tell application "System Events"
			tell (first process whose unix id is ${pid})
				repeat with w in windows
					repeat with b in buttons of w
						set bn to name of b
						if bn is in {${names}} then
							click b
							return bn
						end if
					end repeat
					try
						repeat with s in sheets of w
							repeat with b in buttons of s
								set bn to name of b
								if bn is in {${names}} then
									click b
									return bn
								end if
							end repeat
						end repeat
					end try
				end repeat
			end tell
		end tell
		return ""
	`;
	const clicked = await osascript(source);
	return clicked === "" ? undefined : clicked;
};

/**
 * Windows counterpart of `clickDialogButton`. ExtendScript `confirm()`
 * shows a Win32 dialog (class `#32770`, title "Script Alert") that is an
 * *owned top-level* window of the AE process — it is owned by the main
 * window but has no parent, so it never appears under
 * `EnumChildWindows(MainWindowHandle)` (verified by live window dump on
 * the Windows devnode; Issue #851). It does show up in `EnumWindows`
 * filtered by the AfterFX pid. The buttons are plain `Button` class
 * children whose text may carry a `&` accelerator prefix; `BM_CLICK`
 * dismisses them without needing focus.
 */
/**
 * Windows session isolation: the E2E runner typically executes over ssh,
 * which lands in session 0 — `EnumWindows` there cannot see the interactive
 * session's AE dialogs at all (verified on the devnode: the same script
 * finds 0 windows over ssh and 23 via a session-1 scheduled task). The
 * dismissal script therefore runs through a scheduled task registered with
 * `InteractiveToken` logon, which executes in the user's session. A fixed
 * wrapper reads a per-call request file so the task action never changes.
 *
 * Per-run identity: the scheduled task name, work directory, and request
 * files all carry the runner pid so concurrent or leftover runs can never
 * share state. `cleanupHostDialogTask` unregisters the task and removes
 * the directory at suite teardown; the next run's setup also sweeps
 * stale `ty-plus-e2e-host-dialog-*` tasks/dirs left by killed runners.
 */
const HOST_DIALOG_TASK = `ty-plus-e2e-host-dialog-${process.pid}`;
const HOST_DIALOG_DIR = path.join(
	os.tmpdir(),
	`ty-plus-e2e-host-dialog-${process.pid}`,
);
const HOST_DIALOG_TASK_PREFIX = "ty-plus-e2e-host-dialog-";

const HOST_DIALOG_WRAPPER_PS1 = `
$ErrorActionPreference = "SilentlyContinue"
$dir = [System.IO.Path]::GetFullPath('${HOST_DIALOG_DIR}')
# Canonical containment: the request must name a script and an output
# file directly inside THIS run's directory. GetFullPath collapses dot
# segments, and the parent must equal the run dir exactly — sibling
# prefixes (host-dialog-123 vs host-dialog-1234) and traversal are
# both refused.
function Test-InRunDir([string]$p) {
  if (-not $p) { return $false }
  $full = [System.IO.Path]::GetFullPath($p)
  $parent = [System.IO.Path]::GetDirectoryName($full)
  return ($parent -eq $dir -and $full.StartsWith($dir + [System.IO.Path]::DirectorySeparatorChar))
}
# GetFullPath is purely lexical: a junction or symlink inside the run
# dir would let script/out resolve outside it while still passing the
# containment check. Reject any path that traverses a reparse point —
# the run dir itself is checked once before the drain loop, and each
# request's script/out (direct children) here. A not-yet-created out
# file has no reparse point of its own; its parent is already covered.
function Test-ReparseFree([string]$p) {
  $item = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue
  if (-not $item) { return $true }
  return (-not ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint))
}
$dirItem = Get-Item -LiteralPath $dir -Force -ErrorAction SilentlyContinue
if (-not $dirItem -or ($dirItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
  # The run dir itself is a link — every contained path is untrusted.
  exit 2
}
$deadline = (Get-Date).AddSeconds(40)
while ((Get-Date) -lt $deadline) {
  $requests = @(Get-ChildItem -Path $dir -Filter 'request-*.json' -File -ErrorAction SilentlyContinue |
               Sort-Object Name)
  if ($requests.Count -eq 0) {
    # Drain window: a request written just after the last scan still gets
    # picked up while this task instance is alive (bounded by the 45s
    # ExecutionTimeLimit registered on the task).
    Start-Sleep -Milliseconds 500
    continue
  }
  foreach ($reqFile in $requests) {
    # Claim before running so a second task instance can never take the
    # same request.
    $running = $reqFile.FullName + '.running'
    try { Rename-Item -Path $reqFile.FullName -NewName ($reqFile.Name + '.running') -ErrorAction Stop }
    catch { continue }
    $req = Get-Content $running -Raw | ConvertFrom-Json
    if (-not $req -or -not $req.script -or -not $req.out -or
        -not (Test-InRunDir $req.script) -or -not (Test-InRunDir $req.out) -or
        -not (Test-ReparseFree $req.script) -or -not (Test-ReparseFree $req.out) -or
        -not $req.script.EndsWith('.ps1')) {
      Remove-Item $running -Force -ErrorAction SilentlyContinue
      continue
    }
    & powershell.exe -NoProfile -File $req.script 2>&1 | Out-File -FilePath "$($req.out)" -Encoding utf8
    # The done marker carries the child's exit code so the runner can
    # distinguish a clean dismissal from a crashed/failed script.
    "$LASTEXITCODE" | Out-File ($req.out + ".done") -Encoding ascii
    Remove-Item $running -Force -ErrorAction SilentlyContinue
  }
}
`;

/** `kill(pid, 0)` liveness probe — EPERM still means the process exists. */
const pidAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
};

/**
 * Removes per-run host-dialog directories whose owning runner pid is no
 * longer alive. The pid suffix is authoritative: a live runner's
 * directory is never removed regardless of age (a long suite can sit
 * idle between dialog calls for over an hour), and a foreign or
 * malformed directory name is never touched. Pid reuse can only ever
 * *keep* a stale directory — the safe direction for a temp sweep.
 */
export const sweepStaleHostDialogDirs = async (
	tmpRoot: string,
	excludeDirName: string,
): Promise<string[]> => {
	const removed: string[] = [];
	let entries: string[];
	try {
		entries = await readdir(tmpRoot);
	} catch {
		return removed;
	}
	await Promise.all(
		entries
			.filter((name) => {
				if (name === excludeDirName) return false;
				if (!name.startsWith(HOST_DIALOG_TASK_PREFIX)) return false;
				const suffix = name.slice(HOST_DIALOG_TASK_PREFIX.length);
				if (!/^\d+$/.test(suffix)) return false;
				// pid 0 is not a real owner — kill(0, 0) would report the
				// whole process group as alive and pin the directory.
				return Number(suffix) > 0;
			})
			.map(async (name) => {
				const ownerPid = Number(name.slice(HOST_DIALOG_TASK_PREFIX.length));
				if (pidAlive(ownerPid)) return;
				try {
					await rm(path.join(tmpRoot, name), {
						recursive: true,
						force: true,
					});
					removed.push(name);
				} catch {
					// vanished or unreadable — skip
				}
			}),
	);
	return removed;
};

/**
 * The wrapper writes the child powershell.exe exit code into the `.done`
 * marker. Anything but a clean 0 means the dismissal script itself
 * failed — that is not a "no dialog" answer and must surface as an
 * error instead of an empty button result.
 */
export const assertHostDialogChildExit = (doneContent: string): void => {
	const code = Number.parseInt(doneContent.trim(), 10);
	if (!Number.isFinite(code) || code !== 0) {
		throw new Error(
			`host-dialog task script exited with code ${doneContent.trim() || "unknown"}`,
		);
	}
};

let hostDialogTaskReady: Promise<void> | null = null;

const ensureHostDialogTask = async (): Promise<void> => {
	if (hostDialogTaskReady) return hostDialogTaskReady;
	hostDialogTaskReady = (async () => {
		await mkdir(HOST_DIALOG_DIR, { recursive: true });
		const wrapperPath = path.join(HOST_DIALOG_DIR, "wrapper.ps1");
		await writeFile(wrapperPath, HOST_DIALOG_WRAPPER_PS1);
		const registerPs = `
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -File "${wrapperPath}"'
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Seconds 45) -MultipleInstances Parallel
Register-ScheduledTask -TaskName '${HOST_DIALOG_TASK}' -Action $action -Principal $principal -Settings $settings -Force | Out-Null
# Sweep tasks left behind by killed runners. The pid suffix identifies
# the owning runner — a task whose pid is still alive belongs to a live
# concurrent run and must never be unregistered.
Get-ScheduledTask -TaskName '${HOST_DIALOG_TASK_PREFIX}*' -ErrorAction SilentlyContinue |
  Where-Object { $_.TaskName -ne '${HOST_DIALOG_TASK}' } |
  ForEach-Object {
    $suffix = $_.TaskName.Substring('${HOST_DIALOG_TASK_PREFIX}'.Length)
    $ownerPid = 0
    if ([int]::TryParse($suffix, [ref]$ownerPid) -and $ownerPid -gt 0) {
      if (Get-Process -Id $ownerPid -ErrorAction SilentlyContinue) { return }
    }
    Unregister-ScheduledTask -TaskName $_.TaskName -Confirm:$false -ErrorAction SilentlyContinue
  }
`;
		await execFileAsync(
			"powershell.exe",
			["-NoProfile", "-Command", registerPs],
			{ timeout: 30_000 },
		);
		// Same sweep for stale per-run directories under the temp root.
		try {
			await sweepStaleHostDialogDirs(
				os.tmpdir(),
				path.basename(HOST_DIALOG_DIR),
			);
		} catch {
			// best-effort sweep only
		}
	})();
	try {
		await hostDialogTaskReady;
	} catch (error) {
		hostDialogTaskReady = null;
		throw error;
	}
};

/**
 * Teardown counterpart of `ensureHostDialogTask`: unregister this run's
 * scheduled task and remove its work directory so no per-run state
 * outlives the suite. Best-effort — never throws.
 */
export const cleanupHostDialogTask = async (): Promise<void> => {
	if (process.platform !== "win32") return;
	try {
		await execFileAsync(
			"schtasks.exe",
			["/delete", "/tn", HOST_DIALOG_TASK, "/f"],
			{ timeout: 15_000 },
		);
	} catch {
		// task may never have been registered
	}
	await rm(HOST_DIALOG_DIR, { recursive: true, force: true }).catch(() => {});
};

/**
 * Publishes a host-dialog request atomically. The session-1 wrapper
 * drains `request-*.json` continuously, so a direct writeFile could be
 * claimed mid-write as truncated JSON (ConvertFrom-Json fails, the
 * request is discarded, and the runner waits out the full deadline).
 * Writing to a `.tmp` sibling first and renaming keeps every visible
 * `request-*.json` complete; the tmp name never matches the wrapper's
 * `request-*.json` filter.
 */
export const publishHostDialogRequest = async (
	dir: string,
	fileName: string,
	payload: { script: string; out: string },
): Promise<string> => {
	const tmpPath = path.join(dir, `${fileName}.tmp`);
	const finalPath = path.join(dir, fileName);
	await writeFile(tmpPath, JSON.stringify(payload));
	await rename(tmpPath, finalPath);
	return finalPath;
};

let hostDialogCallSeq = 0;

const runHostDialogScriptInSession = async (
	script: string,
): Promise<{ stdout: string; stderr: string }> => {
	await ensureHostDialogTask();
	const seq = ++hostDialogCallSeq;
	const scriptPath = path.join(
		HOST_DIALOG_DIR,
		`dlg-${process.pid}-${seq}.ps1`,
	);
	const outPath = path.join(HOST_DIALOG_DIR, `dlg-${process.pid}-${seq}.out`);
	// Windows PowerShell 5.1 decodes .ps1 files without a BOM using the
	// system ANSI codepage, which mangles the localized button labels
	// ("キャンセル"/"いいえ") into invalid syntax and kills the script
	// before it can click anything. The BOM forces UTF-8 decoding.
	await writeFile(scriptPath, `\uFEFF${script}`);
	// Per-call request file: concurrent calls in this process never share
	// a request payload, and the wrapper claims each file atomically.
	// Published via tmp+rename so the draining wrapper can never observe
	// a partially-written JSON document.
	const requestFileName = `request-${process.pid}-${seq}.json`;
	const requestPath = await publishHostDialogRequest(
		HOST_DIALOG_DIR,
		requestFileName,
		{ script: scriptPath, out: outPath },
	);
	const tmpRequestPath = `${requestPath}.tmp`;
	await rm(`${outPath}.done`, { force: true });
	await execFileAsync("schtasks.exe", ["/run", "/tn", HOST_DIALOG_TASK], {
		timeout: 15_000,
	});
	// Must outlive the task's 45s ExecutionTimeLimit so a hung script is
	// reported only after Windows has already killed the task instance.
	const deadline = Date.now() + 50_000;
	let doneContent = "";
	for (;;) {
		try {
			doneContent = await readFile(`${outPath}.done`, "utf8");
			break;
		} catch {
			if (Date.now() > deadline) {
				throw new Error("host-dialog task did not produce output in time");
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}
	const text = await readFile(outPath, "utf8");
	// Per-call artifacts are single-use; do not accumulate dlg-*/request-*
	// files in the run directory (the whole dir is removed at teardown).
	await Promise.all(
		[
			scriptPath,
			outPath,
			`${outPath}.done`,
			requestPath,
			`${requestPath}.running`,
			tmpRequestPath,
		].map((file) => rm(file, { force: true }).catch(() => {})),
	);
	// The done marker carries the child powershell.exe exit code; a
	// non-zero exit means the dismissal script itself failed (syntax,
	// access denied, killed by the task time limit) — that is not a
	// successful "no dialog" answer and must surface as an error.
	assertHostDialogChildExit(doneContent);
	// stdout and stderr are merged by the wrapper; protocol lines carry
	// prefixes (`BUTTON:` / `DIAG `) so stray PS error text can never be
	// mistaken for a clicked label.
	const lines = text.split(/\r?\n/);
	const buttonLine = lines.find((line) => line.startsWith("BUTTON:"));
	const diagnostics = lines
		.filter((line) => line.startsWith("DIAG "))
		.join(" ; ");
	return {
		stdout: buttonLine ? buttonLine.slice("BUTTON:".length).trim() : "",
		stderr: diagnostics,
	};
};

/**
 * AE-instance targeting for the Windows dismissal. A native confirm()
 * belongs to exactly one AfterFX process — the one hosting this run's
 * panels. Clicking a matching dialog on a *different* AE instance could
 * confirm a destructive action the run never triggered, so candidates
 * are narrowed fail-closed:
 *
 * 1. `cdpPorts` — this run's live surface debug ports. Each port's
 *    listener is a CEPHtmlEngine process; walking its parent chain to
 *    AfterFX.exe names the exact host instance. This is the authoritative
 *    scope: it follows the surfaces, not process-name guesses.
 * 2. `installPattern` — the AE install dir name (e.g. "Adobe After
 *    Effects 2027") derived from the managed root's version directory,
 *    matched against each AfterFX process image path, used only when no
 *    CDP port resolves.
 * 3. Neither: proceed only when exactly one AfterFX process exists;
 *    multiple candidates refuse rather than guess.
 */
const aeInstallPatternForManagedRoot = (
	realManagedRoot: string | undefined,
): string | undefined => {
	if (!realManagedRoot) return undefined;
	// managedRoot = <supportRoot>/ty-plus; supportRoot's basename is the
	// AE version directory ("27.0"), major+2000 gives the release year.
	const versionDir = path.basename(path.dirname(realManagedRoot));
	const major = Number.parseInt(versionDir, 10);
	if (!Number.isFinite(major) || major <= 0) return undefined;
	return `Adobe After Effects ${2000 + major}`;
};

const clickDialogButtonWindows = async (
	buttonNames: string[],
	target: { cdpPorts: number[]; installPattern?: string },
): Promise<{ button?: string; diagnostics?: string }> => {
	const namesJson = JSON.stringify(buttonNames);
	const portsJson = JSON.stringify(target.cdpPorts);
	const pattern = (target.installPattern ?? "").replace(/'/g, "''");
	const script = `
$ErrorActionPreference = "SilentlyContinue"
$names = '${namesJson}' | ConvertFrom-Json
$ports = '${portsJson}' | ConvertFrom-Json
$pattern = '${pattern}'
# Resolve the AfterFX pid hosting this run's surfaces: each CDP debug
# port is served by a CEPHtmlEngine process; its parent chain ends at
# the AfterFX.exe that owns the panel.
$hostPids = @{}
foreach ($port in @($ports)) {
  $listen = Get-NetTCPConnection -LocalPort ([int]$port) -State Listen -ErrorAction SilentlyContinue |
            Select-Object -First 1
  if (-not $listen) { continue }
  $cur = [int]$listen.OwningProcess
  for ($depth = 0; $depth -lt 8 -and $cur -gt 0; $depth++) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$cur" -ErrorAction SilentlyContinue
    if (-not $proc) { break }
    if ($proc.Name -eq 'AfterFX.exe') { $hostPids[[int]$proc.ProcessId] = $true; break }
    $cur = [int]$proc.ParentProcessId
  }
}
$candidates = New-Object System.Collections.Generic.List[System.Diagnostics.Process]
if ($hostPids.Count -gt 0) {
  foreach ($p in @(Get-Process AfterFX -ErrorAction SilentlyContinue)) {
    if ($hostPids.ContainsKey([int]$p.Id)) { $candidates.Add($p) }
  }
} else {
  foreach ($p in @(Get-Process AfterFX -ErrorAction SilentlyContinue)) {
    if ($pattern -ne '') {
      $img = $p.Path
      if (-not $img -or $img -notlike "*$pattern*") { continue }
    }
    $candidates.Add($p)
  }
}
if ($candidates.Count -eq 0) {
  Write-Output "DIAG no AfterFX candidate (ports=$($ports -join ',') pattern=$pattern)"
  exit 1
}
if ($candidates.Count -gt 1) {
  $desc = @($candidates | ForEach-Object { "$($_.Id):$($_.Path)" }) -join ' | '
  Write-Output "DIAG ambiguous AfterFX candidates: $desc"
  exit 3
}
$pids = @{}
$pids[[int]$candidates[0].Id] = $true
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public class W32Dlg {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  public static List<IntPtr> TopLevel() {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static List<IntPtr> Children(IntPtr parent) {
    var list = new List<IntPtr>();
    EnumChildWindows(parent, (h, l) => { list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static string Cls(IntPtr h) { var s = new StringBuilder(64); GetClassName(h, s, 64); return s.ToString(); }
  public static string Text(IntPtr h) { var s = new StringBuilder(256); GetWindowText(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint pid; GetWindowThreadProcessId(h, out pid); return pid; }
}
"@
$BM_CLICK = 0x00F5
$dialogs = New-Object System.Collections.Generic.List[IntPtr]
foreach ($h in [W32Dlg]::TopLevel()) {
  if (-not $pids.ContainsKey([int][W32Dlg]::Pid($h))) { continue }
  if (-not [W32Dlg]::IsWindowVisible($h)) { continue }
  if ([W32Dlg]::Cls($h) -eq '#32770') { $dialogs.Add($h) }
}
# Fallback: some hosts may parent the dialog instead of owning it. Scope
# to the single resolved candidate — never enumerate other AfterFX
# instances.
$main = $candidates[0].MainWindowHandle
if ($main -ne [IntPtr]::Zero) {
  foreach ($ch in [W32Dlg]::Children($main)) {
    if ([W32Dlg]::IsWindowVisible($ch) -and [W32Dlg]::Cls($ch) -eq '#32770') { $dialogs.Add($ch) }
  }
}
if ($dialogs.Count -gt 8) { $dialogs = $dialogs.GetRange(0, 8) }
# Prefer dialogs titled like the scripting alert; fall back to any
# #32770 that carries a matching button label.
$ordered = @($dialogs | Where-Object { [W32Dlg]::Text($_) -match '(?i)script' }) +
           @($dialogs | Where-Object { [W32Dlg]::Text($_) -notmatch '(?i)script' })
foreach ($dlg in $ordered) {
  foreach ($btn in [W32Dlg]::Children($dlg)) {
    if ([W32Dlg]::Cls($btn) -ne 'Button') { continue }
    $label = ([W32Dlg]::Text($btn) -replace '&', '')
    if ($names -contains $label) {
      [W32Dlg]::SendMessage($btn, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
      Write-Output "BUTTON:$label"
      exit 0
    }
  }
}
# Miss: dump every visible top-level window owned by an AfterFX process so
# the failure reason shows what the modal actually looked like (class,
# title, button labels). stderr survives the non-zero exit via execFile.
foreach ($h in [W32Dlg]::TopLevel()) {
  if (-not $pids.ContainsKey([int][W32Dlg]::Pid($h))) { continue }
  if (-not [W32Dlg]::IsWindowVisible($h)) { continue }
  $cls = [W32Dlg]::Cls($h)
  $ttl = [W32Dlg]::Text($h)
  $btns = @()
  foreach ($ch in [W32Dlg]::Children($h)) {
    if ([W32Dlg]::Cls($ch) -eq 'Button') { $btns += ([W32Dlg]::Text($ch) -replace '&', '') }
  }
  Write-Output "DIAG win cls=$cls title=$ttl buttons=$($btns -join '|')"
}
exit 2
`;
	try {
		const { stdout, stderr } = await runHostDialogScriptInSession(script);
		const name = stdout.trim();
		return {
			button: name === "" ? undefined : name,
			diagnostics: stderr || undefined,
		};
	} catch (error) {
		return { diagnostics: `task-error: ${String(error)}` };
	}
};

export type HostDialogDismissal = {
	dismissed: boolean;
	button?: string;
	reason?: string;
	/** Milliseconds from poll start until the dialog was found/clicked. */
	elapsedMs?: number;
};

/**
 * A host confirm that takes this long to *appear* is ExtendScript-engine
 * backlog evidence, not a healthy open — report it as a rescue so the
 * case cannot pass silently on a stalled host.
 */
const HOST_DIALOG_SLOW_APPEAR_MS = 30_000;

const noteSlowHostDialog = (
	ctx: E2EContext,
	elapsedMs: number,
	probeNotes: readonly string[],
): void => {
	if (elapsedMs <= HOST_DIALOG_SLOW_APPEAR_MS) return;
	const probeSuffix =
		probeNotes.length > 0 ? ` (${probeNotes.join(" ; ")})` : "";
	ctx.noteRescue(
		`host confirm dialog took ${elapsedMs}ms to appear${probeSuffix}`,
	);
};

/**
 * The confirm() evalScript queues on the shared ExtendScript engine,
 * which stays busy for a while after a sandbox activate reloads every
 * surface (observed >20s on the Windows devnode). The host-side timeout
 * is 10min, so the dismissal window must cover engine backlog drain —
 * a shorter poll reports "no dialog" while the modal simply has not
 * been dispatched yet, and teardown then cancels the pending evalScript.
 */
const HOST_DIALOG_APPEAR_TIMEOUT_MS = 120_000;

/**
 * In-page probe run over CDP while the host-dialog poll misses. The
 * delete-confirm path calls ExtendScript `confirm()` through
 * `__adobe_cep__.evalScript`; when the modal never appears we need to know
 * which layer failed: a frozen JS thread means the surface is blocked
 * inside the evalScript call (confirm pending but not rendered as #32770),
 * a live JS thread with a dead evalScript means the CEP transport/engine
 * dropped the request, and a live evalScript means the script ran without
 * producing a window at all.
 */
const SURFACE_PROBE_EXPRESSION = `new Promise((resolve) => {
	const api = window.__adobe_cep__;
	const hasA = typeof api?.evalScript === "function";
	const hasC = typeof window.CSInterface === "function";
	const finish = (evalRes) => resolve(JSON.stringify({
		hasA, hasC, evalRes,
		url: String(location.href).slice(0, 120),
	}));
	if (!hasA && !hasC) { finish("no-bridge"); return; }
	const timer = setTimeout(() => finish("evalScript-TIMEOUT-5s"), 5000);
	try {
		const fn = hasA
			? api.evalScript.bind(api)
			: new CSInterface().evalScript.bind(new CSInterface());
		fn("1+1", (r) => { clearTimeout(timer); finish("evalScript:" + String(r)); });
	} catch (e) { clearTimeout(timer); finish("evalScript-threw:" + String(e)); }
})`;

const probeSurfaceBridge = async (
	ctx: E2EContext,
): Promise<string | undefined> => {
	try {
		const live = await ctx.refreshLiveSurfaces();
		// Prefer the dialog surfaces that host destructive confirms; fall
		// back to any live surface since they share the ExtendScript engine.
		const candidates = [
			...live.filter((s) => s.kind === "dialog"),
			...live.filter((s) => s.kind !== "dialog"),
		].slice(0, 2);
		const notes: string[] = [];
		for (const surface of candidates) {
			const wsUrl = surface.target.webSocketDebuggerUrl;
			if (!wsUrl) continue;
			let conn: Cdp | null = null;
			try {
				conn = await connect(wsUrl, 5_000);
				const raw = await conn.evaluate(SURFACE_PROBE_EXPRESSION, 15_000);
				notes.push(`${surface.surfaceId}=${String(raw)}`);
			} catch (error) {
				notes.push(
					`${surface.surfaceId}=js-${error instanceof Error ? error.message : String(error)}`,
				);
			} finally {
				conn?.close();
			}
		}
		return notes.length > 0 ? `probe ${notes.join(" ; ")}` : undefined;
	} catch {
		return undefined;
	}
};

/**
 * Dismiss a pending native host `confirm()` dialog on the AE instance that
 * hosts the E2E panels. `accept: false` answers Cancel/No (non-destructive
 * gate stays intact); `accept: true` answers OK/Yes.
 */
const dismissHostConfirmDialogInner = async (
	ctx: E2EContext,
	{
		accept = false,
		timeoutMs = HOST_DIALOG_APPEAR_TIMEOUT_MS,
	}: { accept?: boolean; timeoutMs?: number } = {},
): Promise<HostDialogDismissal> => {
	if (process.platform === "win32") {
		// The confirm() evalScript queues on the shared ExtendScript
		// engine; poll until the modal actually appears.
		const deadline = Date.now() + timeoutMs;
		const startedAt = Date.now();
		const buttonNames = accept ? OK_BUTTONS : CANCEL_BUTTONS;
		// Scope dismissal to the AE instance hosting this run's surfaces:
		// the PS side walks each surface's CDP port owner up to AfterFX.exe.
		// Re-resolve per poll — surfaces respawn and ports change mid-run.
		const targetFor = async () => {
			let cdpPorts: number[] = [];
			try {
				cdpPorts = (await ctx.refreshLiveSurfaces())
					.map((s) => s.port)
					.filter((p): p is number => typeof p === "number")
					.slice(0, 4);
			} catch {
				// surface enumeration is best-effort; install-path fallback applies
			}
			return {
				cdpPorts,
				installPattern: aeInstallPatternForManagedRoot(
					ctx.options.realManagedRoot,
				),
			};
		};
		let lastError = "no matching dialog button found";
		let lastDiagnostics: string | undefined;
		const probeNotes: string[] = [];
		const probeMarks = [20_000, 70_000];
		while (Date.now() < deadline) {
			const elapsed = Date.now() - startedAt;
			if (probeMarks.length > 0 && elapsed >= probeMarks[0]) {
				probeMarks.shift();
				const note = await probeSurfaceBridge(ctx);
				if (note) probeNotes.push(note);
			}
			const result = await clickDialogButtonWindows(
				buttonNames,
				await targetFor(),
			).catch((error: unknown): { button?: string; diagnostics?: string } => {
				lastError = String(error);
				return {};
			});
			if (result.button) {
				const elapsedMs = Date.now() - startedAt;
				noteSlowHostDialog(ctx, elapsedMs, probeNotes);
				return { dismissed: true, button: result.button, elapsedMs };
			}
			if (result.diagnostics) lastDiagnostics = result.diagnostics;
			await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
		const probeSuffix =
			probeNotes.length > 0 ? ` ; ${probeNotes.join(" ; ")}` : "";
		return {
			dismissed: false,
			elapsedMs: Date.now() - startedAt,
			reason: `${lastDiagnostics ?? lastError}${probeSuffix}`,
		};
	}
	if (process.platform !== "darwin") {
		return {
			dismissed: false,
			reason: "native dialog dismissal is unsupported on this platform",
		};
	}
	const realRoot = ctx.options.realManagedRoot;
	if (!realRoot) {
		return { dismissed: false, reason: "realManagedRoot not configured" };
	}
	const appPath = await aeAppPathForManagedRoot(realRoot);
	if (!appPath) {
		return { dismissed: false, reason: `no AE .app found near ${realRoot}` };
	}
	const pid = await aePidForApp(appPath);
	if (!pid) {
		return { dismissed: false, reason: `no running process for ${appPath}` };
	}
	// The confirm() modal can take a while to appear after the
	// destructive action (shared ExtendScript engine backlog); poll for
	// it instead of checking once.
	const deadline = Date.now() + timeoutMs;
	const startedAt = Date.now();
	const buttonNames = accept ? OK_BUTTONS : CANCEL_BUTTONS;
	let lastError = "no matching dialog button found";
	while (Date.now() < deadline) {
		const button = await clickDialogButton(pid, buttonNames).catch(
			(error: unknown) => {
				lastError = String(error);
				return undefined;
			},
		);
		if (button) {
			const elapsedMs = Date.now() - startedAt;
			noteSlowHostDialog(ctx, elapsedMs, []);
			return { dismissed: true, button, elapsedMs };
		}
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	}
	return {
		dismissed: false,
		elapsedMs: Date.now() - startedAt,
		reason: lastError,
	};
};

/**
 * Public entry point. Wraps the platform dismissal so every attempt —
 * hit or miss — is recorded as a per-stage host-dialog event (drained
 * by run.ts into `*-host-dialogs.json` evidence), and a successful
 * dismissal resolves one pending host-dialog expectation registered by
 * the triggering case.
 */
export const dismissHostConfirmDialog = async (
	ctx: E2EContext,
	{
		accept = false,
		timeoutMs = HOST_DIALOG_APPEAR_TIMEOUT_MS,
		stage = "unlabeled",
	}: { accept?: boolean; timeoutMs?: number; stage?: string } = {},
): Promise<HostDialogDismissal> => {
	const result = await dismissHostConfirmDialogInner(ctx, {
		accept,
		timeoutMs,
	});
	if (result.dismissed) ctx.resolveHostDialog();
	ctx.noteHostDialogEvent({
		stage,
		accept,
		dismissed: result.dismissed,
		elapsedMs: result.elapsedMs,
		button: result.button,
		reason: result.reason,
	});
	return result;
};
