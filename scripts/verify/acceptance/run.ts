#!/usr/bin/env bun
/**
 * E2E acceptance runner (Issue #108).
 *
 * Executes registered cases against live CEP surfaces and writes JSON
 * evidence. Statuses map to docs/verification/e2e-acceptance/index.md.
 *
 * Usage:
 *   bun run scripts/verify/acceptance/run.ts \
 *     --extension-dir "$HOME/Library/Application Support/Adobe/CEP/extensions/app.ty-plus.dev" \
 *     --managed-root "/Applications/Adobe After Effects 2026/ty-plus" \
 *     --suite smoke
 *
 * Evidence is written under `.tmp/e2e/<timestamp>/` by default (ephemeral,
 * never committed). Pass --out only to redirect it to another scratch dir;
 * do not point it into docs/verification/ — raw artifacts are not tracked
 * (#1049). Summarize outcomes into results/<date>-<host>-<build>.md instead.
 *
 * Options:
 *   --ensure-panels  When no panel surface is live, attach to the running
 *                    After Effects through the ae-a8n in-AE dispatcher and
 *                    open the missing panels autonomously (Window-menu
 *                    command for the first panel, requestOpenExtension for
 *                    the rest). Requires the dispatcher to be installed and
 *                    active: `ae-a8n dispatcher prepare` +
 *                    `ae-a8n startup install` (a8n-dispatcher.jsx lands in
 *                    <AE>/Scripts/Startup and self-activates on AE launch;
 *                    heartbeat under ~/.ae-a8n/dispatcher). This is the only
 *                    attach lane on Windows. Bring-up evidence is written to
 *                    panel-bringup.json in the evidence dir. Without the
 *                    flag the runner keeps failing fast when no CEP surface
 *                    is live.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { journeyCases } from "./cases/core/journey";
import { journeySuiteCases } from "./cases/core/journeys";
import { onboardingCases } from "./cases/core/onboarding";
import { resilienceCases } from "./cases/core/resilience";
import { settingsCases } from "./cases/core/settings";
import { catalogCases } from "./cases/features/catalog";
import { debugCases } from "./cases/features/debug";
import { hostCases } from "./cases/features/host";
import { onlineCases } from "./cases/features/online";
import { presetCreateCases } from "./cases/features/preset-create";
import { widgetCases } from "./cases/features/widgets";
import { workspaceCases } from "./cases/features/workspace";
import { smokeCases } from "./cases/smoke";
import { E2EContext } from "./ctx";
import { resolveEvidenceDir } from "./evidence-dir";
import type { CaseResult, Check, E2ECase } from "./report";
import {
	prepareSandbox,
	pruneE2eSandboxArtifacts,
	recoverInterruptedSandbox,
	type SandboxSession,
	teardownSandbox,
} from "./sandbox";
import {
	acquireAeLock,
	aeScopeForManagedRoot,
	describeOwner,
	releaseAeLock,
} from "./sync/ae-lock";
import {
	type AeSessionEvidence,
	type AeSessionHandle,
	attachAeSession,
	collectAeDiagnostics,
	describeAeSession,
	isAeSessionHandle,
} from "./sync/ae-session";
import {
	cleanupHostDialogTask,
	dismissHostConfirmDialog,
} from "./ui/host-dialog";
import {
	ensureLivePanels,
	type PanelBringUpEvidence,
	panelPredicate,
	readPanelMenuLabels,
} from "./ui/panel-bringup";
import { listLiveSurfaces } from "./ui/surfaces";

const option = (name: string): string | undefined =>
	process.argv
		.slice(2)
		.find((a) => a.startsWith(`--${name}=`))
		?.split("=")
		.slice(1)
		.join("=");

const SUITES: Record<string, E2ECase[]> = {
	smoke: smokeCases,
	resilience: resilienceCases,
	settings: settingsCases,
	widgets: widgetCases,
	catalog: catalogCases,
	debug: debugCases,
	host: hostCases,
	journey: journeyCases,
	journeys: journeySuiteCases,
	online: onlineCases,
	onboarding: onboardingCases,
	"preset-create": presetCreateCases,
	workspace: workspaceCases,
};

/**
 * Managed root candidates for a specific AE release year. The running
 * panels belong to exactly one AE install; with several versions installed
 * (e.g. AE 2026 + AE 2027 side by side) "newest dir wins" picks the wrong
 * managed root, so prefer the install matching the live `app.version`.
 */
const aeInitCandidates = (year: number): string[] => {
	const roots =
		process.platform === "darwin"
			? ["/Applications"]
			: [
					"C:/Program Files/Adobe",
					"C:/Program Files (x86)/Adobe",
					process.env.ProgramFiles ?? "C:/Program Files",
				];
	const out: string[] = [];
	for (const base of roots) {
		out.push(
			path.join(base, `Adobe After Effects ${year}`, "ty-plus-init.json"),
		);
		out.push(
			path.join(
				base,
				`Adobe After Effects ${year}`,
				`Adobe After Effects ${year}`,
				"ty-plus-init.json",
			),
		);
	}
	return out;
};

const managedRootFromInit = async (
	candidate: string,
): Promise<string | undefined> => {
	try {
		const locator = JSON.parse(await readFile(candidate, "utf8")) as {
			supportRoot?: string;
		};
		if (locator.supportRoot) {
			return path.join(locator.supportRoot, "ty-plus");
		}
	} catch {
		// next candidate
	}
	return undefined;
};

/** Locate the managed root via the newest AE install's ty-plus-init.json. */
const detectManagedRoot = async (): Promise<string | undefined> => {
	const roots =
		process.platform === "darwin"
			? ["/Applications"]
			: [
					"C:/Program Files/Adobe",
					"C:/Program Files (x86)/Adobe",
					process.env.ProgramFiles ?? "C:/Program Files",
				];
	for (const base of roots) {
		let entries: string[] = [];
		try {
			entries = await readdir(base);
		} catch {
			continue;
		}
		const aeDirs = entries
			.filter((e) => /^Adobe After Effects \d/.test(e))
			.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
		for (const dir of aeDirs) {
			for (const candidate of [
				path.join(base, dir, "ty-plus-init.json"),
				path.join(
					base,
					dir,
					`Adobe After Effects ${dir.split(" ").pop()}`,
					"ty-plus-init.json",
				),
			]) {
				const root = await managedRootFromInit(candidate);
				if (root) return root;
			}
		}
	}
	return undefined;
};

/**
 * Resolve the managed root for the AE install actually hosting the live
 * panels. `app.version` reports e.g. `26.5.3x9`; AE release year =
 * 2000 + major version (AE 2026 ↔ v26). Falls back to newest-install
 * detection when no panel is live or the version probe fails.
 */
const detectManagedRootForLiveAe = async (
	ctx: E2EContext,
): Promise<string | undefined> => {
	// The panel can still be booting when the suite starts; retry the
	// version probe before giving up, because the newest-install fallback
	// picks the wrong AE when several versions are installed.
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			const version = String(await ctx.evalScriptOnPanel1("app.version"));
			const major = Number.parseInt(version.trim(), 10);
			if (Number.isFinite(major) && major > 0) {
				for (const candidate of aeInitCandidates(2000 + major)) {
					const root = await managedRootFromInit(candidate);
					if (root) return root;
				}
			}
		} catch {
			// panel not ready yet — retry
		}
		await new Promise((r) => setTimeout(r, 2_000));
	}
	return detectManagedRoot();
};

const main = async (): Promise<void> => {
	const suiteName = option("suite") ?? "smoke";
	const allCases = SUITES[suiteName];
	if (!allCases) {
		throw new Error(
			`unknown suite "${suiteName}" (available: ${Object.keys(SUITES).join(", ")})`,
		);
	}
	const caseFilter = option("case");
	const cases = caseFilter
		? allCases.filter((c) => c.uc === caseFilter)
		: allCases;
	if (cases.length === 0) {
		throw new Error(
			`no case "${caseFilter}" in suite "${suiteName}" (available: ${allCases.map((c) => c.uc).join(", ")})`,
		);
	}
	const extensionDir = option("extension-dir");
	if (!extensionDir) {
		throw new Error("--extension-dir is required");
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	const repoRoot = path.resolve(import.meta.dir, "../../..");
	const outDir = resolveEvidenceDir(repoRoot, option("out"), stamp);
	await mkdir(outDir, { recursive: true });

	const ctx = new E2EContext({
		extensionDir: path.resolve(extensionDir),
		managedRoot: option("managed-root"),
		evidenceDir: outDir,
	});
	const ensurePanels = process.argv.includes("--ensure-panels");
	const surfaces = await ctx.surfaces();
	let liveNow = await listLiveSurfaces(surfaces);
	const liveIds = new Set(liveNow.map((s) => s.extensionId));
	// Same panel definition as ensureLivePanels: the manifest is
	// authoritative, so e.g. `dialog-background-panel` (kind "panel" by
	// substring) never triggers a bring-up on its own.
	const menuLabels = await readPanelMenuLabels(ctx.options.extensionDir);
	const isPanel = panelPredicate(menuLabels);
	const missingPanels = surfaces.filter(
		(s) => isPanel(s) && !liveIds.has(s.extensionId),
	);
	let panelBringUp: PanelBringUpEvidence | null = null;
	// Reused below so the suite's diagnostics attach is the SAME ae-a8n
	// session that performed the bring-up (one dispatcher channel, one
	// sessionRoot under the evidence dir).
	let attachedSession: AeSessionHandle | AeSessionEvidence | null = null;
	if (ensurePanels && missingPanels.length > 0) {
		// Bring-up runs before the AE-instance lock: the lock scope needs
		// the managed root, which is only resolvable once a panel is live
		// for the version probe. The unlocked window is limited to the
		// attach + panel opens themselves; every mutating case still runs
		// under the lock.
		const session = await attachAeSession(outDir, { menuCommands: true });
		if (!isAeSessionHandle(session)) {
			throw new Error(
				`--ensure-panels: could not attach to After Effects via the ae-a8n ` +
					`in-AE dispatcher (${session.error}). Prerequisite: After ` +
					"Effects must be running with the dispatcher installed and " +
					"active — run `ae-a8n dispatcher prepare` then `ae-a8n startup " +
					"install` (places a8n-dispatcher.jsx in <AE>/Scripts/Startup; " +
					"it self-activates on AE launch and heartbeats under " +
					"~/.ae-a8n/dispatcher). On Windows this is the only attach " +
					"lane: the default script transport cannot attach.",
			);
		}
		attachedSession = session;
		panelBringUp = await ensureLivePanels(ctx, session.ae);
		const opened = panelBringUp.entries.filter(
			(e) => e.mechanism !== "already-live",
		);
		console.log(
			`panel bring-up: ${opened
				.map((e) => `${e.surfaceId} via ${e.mechanism}`)
				.join(", ")}`,
		);
		liveNow = await listLiveSurfaces(await ctx.surfaces());
	}
	// With no live surfaces the managed-root probe cannot identify the
	// hosting AE and falls back to "newest install wins" — which can point
	// at a different AE version entirely. Fail fast instead of sandboxing
	// or mutating the wrong install.
	if (liveNow.length === 0) {
		throw new Error(
			ensurePanels
				? "--ensure-panels: no live CEP surfaces after bring-up — " +
						"see panel-bringup.json in the evidence dir"
				: "no live CEP surfaces — start After Effects and open a ty-plus panel first",
		);
	}

	// Resolve against the live AE when --managed-root is not explicit: with
	// several AE versions installed, newest-dir detection can point at an
	// install that is not hosting the panels.
	const realManagedRoot =
		option("managed-root") ?? (await detectManagedRootForLiveAe(ctx));
	if (!realManagedRoot) {
		throw new Error("managed root not found — pass --managed-root");
	}

	// Exclusive AE-instance lock (Issue #641): everything past this point
	// mutates or drives the host (locator rewrite, panel reloads,
	// evalScript cases), so it must not overlap another automation —
	// Aulymo_v04 holds the same lock for its `--owned` runs. Surface
	// discovery and the read-only version probe above run unlocked by
	// necessity (the scope needs the managed root first).
	const aeScope = aeScopeForManagedRoot(realManagedRoot);
	let aeLock: { lockDir: string; runId: string } | null = null;
	if (aeScope) {
		const acquired = acquireAeLock({
			scope: aeScope,
			target: `ty-plus-e2e:${suiteName}`,
		});
		if (acquired.status === "busy") {
			const owner = describeOwner(acquired.owner);
			const alive =
				acquired.holderAlive === null
					? "unknown"
					: acquired.holderAlive
						? "alive"
						: "dead";
			const recoverHint =
				"bun scripts/verify/acceptance/sync/ae-lock.ts --recover " +
				`--managed-root=${realManagedRoot}`;
			throw new Error(
				`AE instance lock is held (${owner}; holder ${alive}). ` +
					"Wait for the other run to finish. If the holder is dead, " +
					`confirm After Effects is idle and run \`${recoverHint}\`.`,
			);
		}
		const runId = (
			JSON.parse(
				await readFile(path.join(acquired.lockDir, "owner.json"), "utf8"),
			) as { runId: string }
		).runId;
		aeLock = { lockDir: acquired.lockDir, runId };
		for (const sig of ["SIGINT", "SIGTERM"] as const) {
			process.once(sig, () => {
				releaseAeLock(acquired.lockDir, runId);
				process.exit(130);
			});
		}
		console.log(`ae-lock: acquired ${aeScope.path} (${acquired.lockDir})`);
	} else {
		console.warn(
			`ae-lock: could not derive AE app name from ${realManagedRoot} — running without the shared lock`,
		);
	}

	try {
		// Read-only AE session attach (Issue #657): proves which host process
		// this run drives and gives failure paths a diagnostics bundle.
		// Reuse the bring-up session when --ensure-panels already attached —
		// it carries the same sessionRoot and (on Windows) the only transport
		// that can reach the host. Best-effort — never blocks the suite.
		const aeSession = attachedSession ?? (await attachAeSession(outDir));
		const aeEvidence = await describeAeSession(aeSession);
		await runSuites(
			ctx,
			suiteName,
			cases,
			realManagedRoot,
			outDir,
			aeSession,
			aeEvidence,
			panelBringUp,
		);
	} finally {
		// Windows host-dialog helper: unregister this run's scheduled task
		// and remove its temp dir so no per-run state outlives the suite.
		await cleanupHostDialogTask();
		if (aeLock) {
			releaseAeLock(aeLock.lockDir, aeLock.runId);
			console.log("ae-lock: released");
		}
	}
};

const runSuites = async (
	ctx: E2EContext,
	suiteName: string,
	cases: E2ECase[],
	realManagedRoot: string,
	outDir: string,
	aeSession: AeSessionHandle | AeSessionEvidence,
	aeEvidence: AeSessionEvidence,
	panelBringUp: PanelBringUpEvidence | null,
): Promise<void> => {
	// Put the locator back if a previous run died mid-sandbox.
	const recovery = await recoverInterruptedSandbox(ctx);
	if (recovery) console.log(`sandbox: ${recovery}`);

	// Sweep leftover sandbox dirs and managed-root snapshot orphans on
	// every run — including --no-sandbox runs, which skip prepareSandbox
	// but still create per-case snapshots (Issue #868).
	await pruneE2eSandboxArtifacts();

	// Sandbox mode (default): run the whole suite against a throwaway copy
	// of the managed root so real user data is never the write target.
	// --no-sandbox opts out for runs that must exercise the real root.
	const sandboxEnabled = !process.argv.includes("--no-sandbox");
	let sandbox: SandboxSession | null = null;
	if (sandboxEnabled) {
		sandbox = await prepareSandbox(ctx, realManagedRoot, outDir);
		ctx.options.managedRoot = sandbox.sandboxRoot;
	}
	if (!sandbox) {
		ctx.options.managedRoot = realManagedRoot;
	}
	ctx.options.realManagedRoot = sandbox?.realRoot ?? realManagedRoot;
	const managedRoot = ctx.options.managedRoot;
	if (!managedRoot) {
		throw new Error("managed root not configured");
	}

	console.log(`suite=${suiteName} cases=${cases.length}`);
	console.log(`extensionDir=${ctx.options.extensionDir}`);
	console.log(`managedRoot=${managedRoot}`);
	if (sandbox) {
		console.log(`realManagedRoot=${sandbox.realRoot} (untouched)`);
	}
	console.log(`evidence=${outDir}`);

	const results: CaseResult[] = [];
	for (const testCase of cases) {
		const started = Date.now();
		let result: CaseResult;
		try {
			const skip = testCase.precondition
				? await testCase.precondition(ctx)
				: null;
			if (skip) {
				result = {
					uc: testCase.uc,
					title: testCase.title,
					status: "SKIP",
					detail: skip,
					checks: [],
					evidence: [],
					durationMs: Date.now() - started,
				};
			} else {
				const out = await testCase.run(ctx);
				const checks: Check[] = [...out.checks];
				// Issue #1061: a step rescued by retry/re-open is a defect
				// signal, not a pass — surface it as a failing check so the
				// flake cannot hide behind a green case.
				const rescues = ctx.drainRescues();
				if (rescues.length > 0) {
					checks.push({
						name: "no-rescue-retries",
						ok: false,
						detail: rescues.join(" || "),
					});
				}
				// Per-stage host-modal timing (Issue #1061): the confirm
				// wait and the completion-alert wait are distinct evidence,
				// not one opaque modal delay.
				const hostDialogs = ctx.drainHostDialogEvents();
				const dialogEvidence =
					hostDialogs.length > 0
						? [
								await ctx.writeEvidence(
									`${testCase.uc}-host-dialogs.json`,
									hostDialogs,
								),
							]
						: [];
				result = {
					uc: testCase.uc,
					title: testCase.title,
					status: checks.filter((c) => !c.ok).length === 0 ? "PASS" : "FAIL",
					detail: out.detail ?? "",
					checks,
					evidence: [...(out.evidence ?? []), ...dialogEvidence],
					durationMs: Date.now() - started,
				};
			}
		} catch (error) {
			const rescues = ctx.drainRescues();
			const detail =
				(error instanceof Error ? error.message : String(error)) +
				(rescues.length > 0 ? ` (rescues: ${rescues.join(" || ")})` : "");
			// Surface the failure immediately: teardown (sandbox repair,
			// AE diagnostics) can hang on an unhealthy host and the
			// results file is only written after it, so a late BLOCKED
			// detail would otherwise be lost with the process.
			console.log(`      BLOCKED detail: ${detail}`);
			const hostDialogs = ctx.drainHostDialogEvents();
			const dialogEvidence =
				hostDialogs.length > 0
					? [
							await ctx
								.writeEvidence(`${testCase.uc}-host-dialogs.json`, hostDialogs)
								.catch(() => null),
						].filter((p): p is string => p !== null)
					: [];
			result = {
				uc: testCase.uc,
				title: testCase.title,
				status: "BLOCKED",
				detail,
				checks: [],
				evidence: dialogEvidence,
				durationMs: Date.now() - started,
			};
		}
		results.push(result);
		console.log(
			`  [${result.status}] ${result.uc} ${result.title} (${result.durationMs}ms)`,
		);
		for (const c of result.checks.filter((c) => !c.ok)) {
			console.log(`      FAIL ${c.name}: ${c.detail}`);
		}
	}

	// Orphaned host confirms: a case that dies between the destructive
	// click and the dismissal leaves a native confirm() modal pending on
	// the shared ExtendScript engine. Every later evalScript then queues
	// behind it — observed wedging the whole next run until manual
	// dismissal.
	//
	// The sweep is scoped to modals this run can attribute to itself: a
	// case registers an expectation via ctx.expectHostDialog() before
	// dispatching the confirm-raising action, and each successful
	// dismissal resolves one. With zero unresolved expectations a
	// pending modal is foreign (user work, another run, host tooling)
	// and is never touched — unprovable provenance means no action.
	// Teardown is still best-effort: it must never fail because a sweep
	// could not run.
	if (ctx.pendingHostDialogCount() > 0) {
		try {
			const sweep = await dismissHostConfirmDialog(ctx, {
				accept: false,
				timeoutMs: 15_000,
				stage: "teardown-sweep",
			});
			if (sweep.dismissed) {
				console.log(
					`  host-dialog sweep: cancelled orphaned confirm (${sweep.button ?? "?"})`,
				);
			} else {
				console.warn(
					`  host-dialog sweep: ${ctx.pendingHostDialogCount()} unresolved expectation(s), no modal found (${sweep.reason ?? "unknown"})`,
				);
			}
		} catch {
			// sweep is best-effort
		}
	} else {
		console.log(
			"  host-dialog sweep: skipped — no unresolved host-dialog expectation",
		);
	}
	// The sweep's own event (and anything recorded outside a case) has no
	// per-case drain — persist it separately rather than dropping it.
	const leftoverDialogs = ctx.drainHostDialogEvents();
	if (leftoverDialogs.length > 0) {
		await ctx
			.writeEvidence("host-dialogs-teardown.json", leftoverDialogs)
			.catch(() => {});
	}

	// Leave sandbox mode before writing the summary so the integrity
	// report is part of the evidence. Teardown never throws for drift —
	// it repairs and reports — but a locator-restore failure must surface.
	let integrity: unknown = null;
	if (sandbox) {
		try {
			integrity = await teardownSandbox(ctx, sandbox, outDir);
			if (
				integrity &&
				(integrity as { cleanAfterRepair?: boolean }).cleanAfterRepair === false
			) {
				console.warn(
					"sandbox: real managed root still differs after repair — see sandbox-integrity.json",
				);
			}
		} catch (error) {
			integrity = {
				error: error instanceof Error ? error.message : String(error),
			};
			console.error(`sandbox teardown failed: ${String(integrity)}`);
		}
	}

	// Host-side evidence for FAIL/BLOCKED runs (Issue #657): crash reports,
	// host logs, session trace, supervision + GUI state via ae-a8n.
	let aeDiagnostics: { dir: string | null; error?: string } | null = null;
	if (results.some((r) => r.status === "FAIL" || r.status === "BLOCKED")) {
		aeDiagnostics = await collectAeDiagnostics(aeSession, outDir);
		if (aeDiagnostics.dir) {
			console.log(`ae-diagnostics: ${aeDiagnostics.dir}`);
		} else if (aeDiagnostics.error) {
			console.warn(`ae-diagnostics: ${aeDiagnostics.error}`);
		}
	}

	const summary = {
		schema: "ty-plus.e2e-run/1",
		suite: suiteName,
		capturedAt: new Date().toISOString(),
		extensionDir: ctx.options.extensionDir,
		managedRoot,
		realManagedRoot: sandbox?.realRoot ?? managedRoot,
		aeSession: aeEvidence,
		panelBringUp,
		aeDiagnostics,
		sandbox: sandbox
			? {
					enabled: true,
					sandboxRoot: sandbox.sandboxRoot,
					integrity,
				}
			: { enabled: false },
		totals: {
			PASS: results.filter((r) => r.status === "PASS").length,
			FAIL: results.filter((r) => r.status === "FAIL").length,
			BLOCKED: results.filter((r) => r.status === "BLOCKED").length,
			SKIP: results.filter((r) => r.status === "SKIP").length,
		},
		results,
	};
	const outFile = path.join(outDir, "run.json");
	await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`);
	console.log(
		`\ntotals: PASS=${summary.totals.PASS} FAIL=${summary.totals.FAIL} BLOCKED=${summary.totals.BLOCKED} SKIP=${summary.totals.SKIP}`,
	);
	console.log(`evidence: ${outFile}`);
	await ctx.close();
	if (summary.totals.FAIL > 0 || summary.totals.BLOCKED > 0) {
		// Set exitCode instead of process.exit(): exiting inside runSuites
		// would skip the caller's finally that releases the AE instance lock
		// and leave a stale owner.json behind (Issue #645).
		process.exitCode = 1;
	}
};

await main();
