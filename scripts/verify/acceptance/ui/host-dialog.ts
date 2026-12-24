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
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
 */
const HOST_DIALOG_TASK = "ty-plus-e2e-host-dialog";
const HOST_DIALOG_DIR = path.join(os.tmpdir(), "ty-plus-e2e-host-dialog");

const HOST_DIALOG_WRAPPER_PS1 = `
$ErrorActionPreference = "SilentlyContinue"
$req = Get-Content '${HOST_DIALOG_DIR}\\request.json' -Raw | ConvertFrom-Json
if (-not $req -or -not $req.script -or -not $req.out) { exit 3 }
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $req.script 2>&1 | Out-File -FilePath "$($req.out)" -Encoding utf8
"done" | Out-File ($req.out + ".done") -Encoding ascii
`;

let hostDialogTaskReady: Promise<void> | null = null;

const ensureHostDialogTask = async (): Promise<void> => {
	if (hostDialogTaskReady) return hostDialogTaskReady;
	hostDialogTaskReady = (async () => {
		await mkdir(HOST_DIALOG_DIR, { recursive: true });
		const wrapperPath = path.join(HOST_DIALOG_DIR, "wrapper.ps1");
		await writeFile(wrapperPath, HOST_DIALOG_WRAPPER_PS1);
		const registerPs = `
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File "${wrapperPath}"'
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName '${HOST_DIALOG_TASK}' -Action $action -Principal $principal -Force | Out-Null
`;
		await execFileAsync(
			"powershell.exe",
			["-NoProfile", "-Command", registerPs],
			{ timeout: 30_000 },
		);
	})();
	try {
		await hostDialogTaskReady;
	} catch (error) {
		hostDialogTaskReady = null;
		throw error;
	}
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
	await writeFile(
		path.join(HOST_DIALOG_DIR, "request.json"),
		JSON.stringify({ script: scriptPath, out: outPath }),
	);
	await rm(`${outPath}.done`, { force: true });
	await execFileAsync("schtasks.exe", ["/run", "/tn", HOST_DIALOG_TASK], {
		timeout: 15_000,
	});
	const deadline = Date.now() + 20_000;
	for (;;) {
		try {
			await readFile(`${outPath}.done`, "utf8");
			break;
		} catch {
			if (Date.now() > deadline) {
				throw new Error("host-dialog task did not produce output in time");
			}
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
	}
	const text = await readFile(outPath, "utf8");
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

const clickDialogButtonWindows = async (
	buttonNames: string[],
): Promise<{ button?: string; diagnostics?: string }> => {
	const namesJson = JSON.stringify(buttonNames);
	const script = `
$ErrorActionPreference = "SilentlyContinue"
$names = '${namesJson}' | ConvertFrom-Json
$pids = @{}
foreach ($p in @(Get-Process AfterFX -ErrorAction SilentlyContinue)) { $pids[[int]$p.Id] = $true }
if ($pids.Count -eq 0) { exit 1 }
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
# Fallback: some hosts may parent the dialog instead of owning it.
foreach ($proc in @(Get-Process AfterFX -ErrorAction SilentlyContinue)) {
  $main = $proc.MainWindowHandle
  if ($main -eq [IntPtr]::Zero) { continue }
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
export const dismissHostConfirmDialog = async (
	ctx: E2EContext,
	{ accept = false }: { accept?: boolean } = {},
): Promise<HostDialogDismissal> => {
	if (process.platform === "win32") {
		// The confirm() evalScript queues on the shared ExtendScript
		// engine; poll until the modal actually appears.
		const deadline = Date.now() + HOST_DIALOG_APPEAR_TIMEOUT_MS;
		const startedAt = Date.now();
		const buttonNames = accept ? OK_BUTTONS : CANCEL_BUTTONS;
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
			const result = await clickDialogButtonWindows(buttonNames).catch(
				(error: unknown): { button?: string; diagnostics?: string } => {
					lastError = String(error);
					return {};
				},
			);
			if (result.button) {
				return { dismissed: true, button: result.button };
			}
			if (result.diagnostics) lastDiagnostics = result.diagnostics;
			await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
		const probeSuffix =
			probeNotes.length > 0 ? ` ; ${probeNotes.join(" ; ")}` : "";
		return {
			dismissed: false,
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
	const deadline = Date.now() + HOST_DIALOG_APPEAR_TIMEOUT_MS;
	const buttonNames = accept ? OK_BUTTONS : CANCEL_BUTTONS;
	let lastError = "no matching dialog button found";
	while (Date.now() < deadline) {
		const button = await clickDialogButton(pid, buttonNames).catch(
			(error: unknown) => {
				lastError = String(error);
				return undefined;
			},
		);
		if (button) return { dismissed: true, button };
		await new Promise((resolve) => setTimeout(resolve, 1_000));
	}
	return { dismissed: false, reason: lastError };
};
