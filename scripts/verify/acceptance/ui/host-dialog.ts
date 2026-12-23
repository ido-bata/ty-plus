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
 * top-level windows with UI Automation and invokes the matching button.
 * On other platforms the helper reports `dismissed: false` and callers
 * keep the documented manual step.
 */
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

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
      Write-Output $label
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
  [Console]::Error.WriteLine("DIAG win cls=$cls title=$ttl buttons=$($btns -join '|')")
}
exit 2
`;
	try {
		const { stdout } = await execFileAsync(
			"powershell.exe",
			["-NoProfile", "-NonInteractive", "-Command", script],
			{ timeout: 25_000 },
		);
		const name = stdout.trim();
		return { button: name === "" ? undefined : name };
	} catch (error) {
		// execFile rejects on the script's `exit 2`; the DIAG dump rides on
		// stderr so a miss still reports what windows were actually present.
		const stderr =
			typeof error === "object" && error !== null && "stderr" in error
				? String((error as { stderr?: unknown }).stderr ?? "")
				: "";
		const diagnostics = stderr
			.split("\n")
			.filter((line) => line.startsWith("DIAG "))
			.join(" ; ");
		return { diagnostics: diagnostics || undefined };
	}
};

export type HostDialogDismissal = {
	dismissed: boolean;
	button?: string;
	reason?: string;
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
		// The confirm() modal can take several seconds to appear after the
		// destructive action; poll for it instead of checking once.
		const deadline = Date.now() + 20_000;
		const buttonNames = accept ? OK_BUTTONS : CANCEL_BUTTONS;
		let lastError = "no matching dialog button found";
		let lastDiagnostics: string | undefined;
		while (Date.now() < deadline) {
			const result = await clickDialogButtonWindows(buttonNames).catch(
				(error: unknown) => {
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
		return {
			dismissed: false,
			reason: lastDiagnostics
				? `${lastError} [${lastDiagnostics}]`
				: lastError,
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
	// The confirm() modal can take several seconds to appear after the
	// destructive action; poll for it instead of checking once.
	const deadline = Date.now() + 20_000;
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
