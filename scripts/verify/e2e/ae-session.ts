/**
 * AE session evidence via `@ido-bata/ae-a8n` (Issue #657).
 *
 * The E2E runner never launches or quits After Effects — it attaches
 * read-only to prove WHICH host process the run targeted (pid, ownership,
 * version) and, when a suite reports FAIL/BLOCKED, collects the host-side
 * diagnostics bundle (crash reports, host logs, session trace) plus the
 * durable supervision report into the run's evidence directory.
 *
 * Everything here is best-effort: a missing/unreachable ae-a8n or an
 * unanswering host must never fail the suite itself — E2E verdicts come
 * from the cases, not from session tooling.
 */
import { cp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { AfterEffects } from "@ido-bata/ae-a8n";

export type AeSessionHandle = {
	ae: AfterEffects;
	sessionRoot: string;
	/** Transport the attach used: "in-ae-dispatcher" or "script-invocation". */
	transport: string;
};

export type AeSessionEvidence = {
	attached: boolean;
	pid: number | null;
	ownership: unknown;
	version: string | null;
	sessionRoot: string | null;
	transport?: string;
	error?: string;
};

const ATTACH_TIMEOUT_MS = 15_000;

/**
 * Attach options shared by both lanes. `menuCommands` is required for
 * `--ensure-panels` bring-up (`ae.menuCommand(...).execute()`); diagnostics
 * callers leave it unset.
 */
const attachOptions = (
	sessionRoot: string,
	menuCommands: boolean | undefined,
	transport?: "in-ae-dispatcher",
) => {
	// The default dispatcher channel (~/.ae-a8n/dispatcher) is single-tenant:
	// parallel verification runs on one machine (separate AE installs or
	// copies) each need their own prepared channel. Select it with
	// TY_PLUS_E2E_AE_A8N_CHANNEL_DIR; unset keeps the default.
	const channelDir =
		transport === "in-ae-dispatcher"
			? process.env.TY_PLUS_E2E_AE_A8N_CHANNEL_DIR?.trim()
			: undefined;
	return {
		sessionRoot,
		timeoutMs: ATTACH_TIMEOUT_MS,
		...(transport
			? {
					transport: {
						kind: transport,
						...(channelDir ? { channelDir } : {}),
					},
				}
			: {}),
		...(menuCommands ? { authorization: { menuCommands: true } } : {}),
	};
};

/**
 * Attach to the running After Effects that hosts the live panels.
 * `sessionRoot` is placed under `evidenceDir` so `diagnostics()` writes
 * its bundle directly into the run evidence.
 *
 * Transport order (Issue #836): the in-AE dispatcher is tried first — it
 * is the only lane that works on Windows, where the default script
 * transport refuses attach-only (every delivery would spawn
 * `AfterFX.exe -r`). On other platforms the script transport remains the
 * fallback when no dispatcher is active. The dispatcher is installed via
 * `ae-a8n dispatcher prepare` + `ae-a8n startup install`
 * (`a8n-dispatcher.jsx` in `<AE>/Scripts/Startup`, self-activating,
 * heartbeat under `~/.ae-a8n/dispatcher`).
 */
export const attachAeSession = async (
	evidenceDir: string,
	options?: { menuCommands?: boolean },
): Promise<AeSessionHandle | AeSessionEvidence> => {
	const sessionRoot = path.join(evidenceDir, "ae-session");
	try {
		const { AfterEffects } = await import("@ido-bata/ae-a8n");
		try {
			const ae = await AfterEffects.attach(
				attachOptions(sessionRoot, options?.menuCommands, "in-ae-dispatcher"),
			);
			return { ae, sessionRoot, transport: "in-ae-dispatcher" };
		} catch (dispatcherError) {
			if (process.platform === "win32") {
				// Script-invocation attach can never succeed on Windows; do not
				// mask the real prerequisite (dispatcher install/activation)
				// behind a guaranteed second failure.
				throw dispatcherError;
			}
			try {
				const ae = await AfterEffects.attach(
					attachOptions(sessionRoot, options?.menuCommands),
				);
				return { ae, sessionRoot, transport: "script-invocation" };
			} catch (scriptError) {
				const dispatcherMsg = describeError(dispatcherError);
				const scriptMsg = describeError(scriptError);
				throw new Error(
					`in-ae-dispatcher: ${dispatcherMsg}; script-invocation: ${scriptMsg}`,
				);
			}
		}
	} catch (error) {
		return {
			attached: false,
			pid: null,
			ownership: null,
			version: null,
			sessionRoot: null,
			error: error instanceof Error ? error.message : String(error),
		};
	}
};

const describeError = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

export const isAeSessionHandle = (
	value: AeSessionHandle | AeSessionEvidence,
): value is AeSessionHandle => "ae" in value;

/**
 * Read-only identity record for run.json: which AE process this run
 * attached to. Never throws.
 */
export const describeAeSession = async (
	handle: AeSessionHandle | AeSessionEvidence,
): Promise<AeSessionEvidence> => {
	if (!isAeSessionHandle(handle)) return handle;
	const { ae, sessionRoot } = handle;
	const evidence: AeSessionEvidence = {
		attached: true,
		pid: null,
		ownership: null,
		version: null,
		sessionRoot,
		transport: handle.transport,
	};
	try {
		evidence.ownership = ae.ownership();
	} catch (error) {
		evidence.error = `ownership: ${error instanceof Error ? error.message : String(error)}`;
	}
	try {
		evidence.version = await ae.version();
	} catch {
		// version probe is informational only
	}
	return evidence;
};

const writeJson = async (
	dir: string,
	name: string,
	value: unknown,
): Promise<void> => {
	await writeFile(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
};

/**
 * Collect host-side diagnostics into `<evidenceDir>/ae-diagnostics/`.
 * Copies the bundle `diagnostics()` wrote under the session root and adds
 * the supervision report + GUI state as JSON. Returns the directory path
 * or an error string; never throws.
 */
export const collectAeDiagnostics = async (
	handle: AeSessionHandle | AeSessionEvidence,
	evidenceDir: string,
): Promise<{ dir: string | null; error?: string }> => {
	if (!isAeSessionHandle(handle)) {
		return { dir: null, error: "no attached AE session" };
	}
	const { ae } = handle;
	const outDir = path.join(evidenceDir, "ae-diagnostics");
	try {
		await mkdir(outDir, { recursive: true });
		const report = ae.diagnostics();
		if (report.bundleDir) {
			await cp(report.bundleDir, path.join(outDir, "bundle"), {
				recursive: true,
			});
		}
		await writeJson(outDir, "session-diagnostics.json", report);
		for (const [name, read] of [
			["supervision.json", () => ae.supervisionState()],
			["gui-state.json", () => ae.guiState()],
		] as const) {
			try {
				await writeJson(outDir, name, await read());
			} catch (error) {
				await writeJson(outDir, name.replace(".json", "-error.json"), {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		}
		return { dir: outDir };
	} catch (error) {
		return {
			dir: null,
			error: error instanceof Error ? error.message : String(error),
		};
	}
};
