/**
 * Debug/diagnostics suite (Issue #108; matrix UC-G02, UC-G03).
 *
 * UC-G02: the debug console is a modeless CEP surface. Messages logged on
 * panel-1 are replayed into a freshly opened console via the replay-request
 * protocol (`dialog-root.tsx`), so close → reopen must show history.
 *
 * UC-G03: dev builds install `__TY_PLUS_OPERATION_WORKER_VERIFY__` on the
 * panel (operation-worker-dev-panel.ts, development-unsigned trust mode
 * only). The case calls that probe — the same entry point
 * `scripts/verify/operation-worker/operation-worker-cep.ts` drives — and asserts the
 * spawn → accept → result → exit evidence shape.
 */

import type { E2EContext } from "../ctx";
import { check, type E2ECase } from "../report";
import { type LiveSurface, listLiveSurfaces } from "../surfaces";
import { closeSurfaceSettled, sleep, waitForDom } from "./shared";

const MARKER = "e2e-g02-replay-marker";

const findConsole = async (ctx: E2EContext): Promise<LiveSurface | null> => {
	const live = await listLiveSurfaces(await ctx.surfaces());
	return (
		live.find(
			(s) => s.kind === "debug-console" || s.surfaceId.includes("debug"),
		) ?? null
	);
};

const closeSurface = async (ctx: E2EContext): Promise<boolean> => {
	// CEP surfaces do not all honour the same close path: `Page.close`
	// works on macOS CEF but leaves the Windows target alive, `window.close()`
	// is ignored for host-opened windows, and `closeExtension()` is the
	// CEP-native shutdown the host itself uses. Try each in turn and verify
	// the target actually disappears before moving on.
	//
	// Every attempt re-resolves the live console first: `requestOpenExtension`
	// retries scheduled by the opener can respawn the window as a *new* CDP
	// target shortly after a successful close, and acting on the stale
	// `surface` captured at open time would then target a dead socket while
	// `findConsole` keeps reporting the respawned window as live (observed
	// as UC-G02 "console did not close" after ~230s).
	const attempts: Array<(s: LiveSurface) => Promise<unknown>> = [
		async (s) => {
			const conn = await ctx.cdp(s);
			await conn.send("Page.close", {}, 5_000);
		},
		async (s) => {
			await ctx.evalJs(s, "window.close()");
		},
		async (s) => {
			await ctx.evalJs(
				s,
				`(() => {
					try {
						if (typeof CSInterface === "function") {
							new CSInterface().closeExtension();
							return "csinterface";
						}
					} catch (e) { /* fall through */ }
					try {
						window.__adobe_cep__?.closeExtension?.();
						return "adobe_cep";
					} catch (e) { return "failed"; }
				})()`,
			);
		},
	];
	for (let round = 0; round < 3; round += 1) {
		const current = await findConsole(ctx);
		if (!current) {
			// Already gone — still confirm it stays gone across the
			// open-retry window before reporting success.
			await sleep(3_000);
			if ((await findConsole(ctx)) === null) return true;
			continue;
		}
		for (const attempt of attempts) {
			// Re-resolve inside the attempt loop too: a respawn between
			// attempts swaps the live target again.
			const target = (await findConsole(ctx)) ?? current;
			try {
				await attempt(target);
			} catch {
				// try the next close path
			}
			const deadline = Date.now() + 4_000;
			while (Date.now() < deadline) {
				await sleep(400);
				if ((await findConsole(ctx)) === null) break;
			}
			if ((await findConsole(ctx)) === null) break;
		}
		if ((await findConsole(ctx)) !== null) continue;
		// A surface can be "closed" yet resurrect: every toggle-console click
		// schedules ~a dozen requestOpenExtension retries spread over several
		// seconds (open-surfaces.ts / transport openDialogSurface), so a click
		// that landed shortly before this close can reopen the window after
		// Page.close succeeds. Confirm the console stays gone across that
		// retry window before reporting success.
		await sleep(3_000);
		if ((await findConsole(ctx)) === null) return true;
	}
	return false;
};

const openConsole = async (ctx: E2EContext): Promise<LiveSurface | null> => {
	const panel = await ctx.requireSurface({ surfaceId: "panel-1" });
	// Same hydration race as the settings dialog: the toggle can exist
	// before its handler attaches, so retry the click until the console
	// surface mounts — but only while no console surface is live, since
	// every click schedules another burst of requestOpenExtension retries.
	const deadline = Date.now() + 30_000;
	let lastClickAt = 0;
	while (Date.now() < deadline) {
		const consoleSurface = await findConsole(ctx);
		if (consoleSurface) {
			// The surface existing is enough to stop clicking: each click
			// schedules more requestOpenExtension retries, and extra opens
			// racing a later close make the console resurrect. Wait for the
			// DOM to mount without firing another open.
			const mounted = await waitForDom(
				ctx,
				consoleSurface,
				`document.querySelectorAll("[data-debug-msg-id]").length > 0 ||
				 (document.body ? document.body.innerHTML.length > 500 : false)`,
				Math.max(1_000, deadline - Date.now()),
			);
			if (mounted) return consoleSurface;
			// Surface exists but DOM never mounted — keep polling; do not
			// click again (the open is already in flight).
		} else if (lastClickAt === 0 || Date.now() - lastClickAt > 8_000) {
			// No console surface yet — the first click may have landed before
			// the toggle handler attached, so retry on a slow cadence.
			await ctx.evalJs(
				panel,
				`(() => {
					const btn = document.querySelector('[data-ws-action="toggle-console"]');
					if (!btn) return "no-toggle";
					btn.click();
					return "clicked";
				})()`,
			);
			lastClickAt = Date.now();
		}
		await sleep(700);
	}
	return null;
};

const consoleState = `(() => ({
	msgCount: document.querySelectorAll("[data-debug-msg-id]").length,
	hasMarker: (document.body ? document.body.innerText : "").includes(${JSON.stringify(MARKER)}),
}))()`;

/**
 * Poll the CEP shared log store (ExtendScript `$__TYPLUS_STORAGE_V1`) until
 * the marker entry has actually persisted. `console.log` reaches the store
 * through an async subscriber chain, and the console's replay snapshot is
 * taken at open time — opening before the write lands loses the entry
 * permanently, which surfaced as UC-G02 marker timeouts under load.
 */
const markerPersisted = async (ctx: E2EContext): Promise<boolean> => {
	const panel = await ctx.requireSurface({ surfaceId: "panel-1" });
	// The retention write is a single debounced (100ms) evalScript with a
	// 500ms host-side timeout and no retry — under ExtendScript-engine
	// congestion that one write can be dropped, and nothing rewrites the
	// store until the NEXT console.* call. Each poll therefore also emits
	// a nudge message so a fresh broadcast re-arms the write (the store
	// write always serializes the full message list, marker included).
	// Without the nudge the check depended on unrelated app logging to
	// retrigger persistence and timed out at 20s on loaded hosts.
	const deadline = Date.now() + 60_000;
	let nudges = 0;
	while (Date.now() < deadline) {
		if (nudges > 0) {
			await ctx
				.evalJs(panel, `console.log("e2e-g02-persist-nudge")`)
				.catch(() => undefined);
		}
		nudges += 1;
		const raw = await ctx.evalScript(
			panel,
			`(function(){
				if (typeof $__TYPLUS_STORAGE_V1 === 'undefined' || typeof $__TYPLUS_STORAGE_V1.$$__data === 'undefined') return 'null';
				var v = $__TYPLUS_STORAGE_V1.$$__data['ty_plus_debug_logs_v1'];
				return v === undefined ? 'null' : JSON.stringify(v);
			})()`,
			15_000,
		);
		if (raw.includes(MARKER)) return true;
		await sleep(2_000);
	}
	return false;
};

export const debugCases: E2ECase[] = [
	{
		uc: "UC-G02",
		title: "debug console reopen replays previously logged messages",
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			try {
				// Guarantee at least one replayable message exists — and that
				// it has actually reached the shared store the console replays
				// from, not just the panel's console pipeline.
				const panel = await ctx.requireSurface({ surfaceId: "panel-1" });
				await ctx.evalJs(panel, `console.log(${JSON.stringify(MARKER)})`);
				const persisted = await markerPersisted(ctx);
				checks.push(
					check(
						"marker persisted to shared log store",
						persisted,
						persisted ? "in ty_plus_debug_logs_v1" : "not found within 60s",
					),
				);

				// Start from a closed console so open/close/reopen is exercised.
				const preExisting = await findConsole(ctx);
				if (preExisting) {
					await closeSurface(ctx);
				}

				const first = await openConsole(ctx);
				checks.push(
					check(
						"debug console opens",
						first !== null,
						first ? "live" : "not live",
					),
				);
				if (!first) {
					return { detail: "console did not open", checks };
				}
				const firstState = (await waitForDom(
					ctx,
					first,
					`(() => { const s = ${consoleState}; return s.hasMarker ? s : null; })()`,
					// Replay responses trickle in per-surface and each
					// responder awaits an ExtendScript tombstone read —
					// under host memory pressure the union can take
					// tens of seconds to complete (Issue #655).
					45_000,
				)) as { msgCount?: number; hasMarker?: boolean } | null;
				checks.push(
					check(
						"marker message visible in first open",
						Boolean(firstState?.hasMarker),
						`msgs=${firstState?.msgCount} marker=${firstState?.hasMarker}`,
					),
				);
				const firstCount = firstState?.msgCount ?? 0;

				const closed = await closeSurface(ctx);
				checks.push(
					check(
						"debug console closes",
						closed,
						closed ? "closed" : "still live",
					),
				);
				if (!closed) {
					return { detail: "console did not close", checks };
				}

				const second = await openConsole(ctx);
				checks.push(
					check(
						"debug console reopens",
						second !== null,
						second ? "live" : "not live",
					),
				);
				if (!second) {
					return { detail: "console did not reopen", checks };
				}
				// Replay is asynchronous: the console paints open-params first,
				// then merges the replay-response bus snapshot. Wait for the
				// marker specifically — msgCount>0 alone can match the single
				// initial row before history arrives.
				const secondState = (await waitForDom(
					ctx,
					second,
					`(() => { const s = ${consoleState}; return s.hasMarker ? s : null; })()`,
					60_000,
				)) as { msgCount?: number; hasMarker?: boolean } | null;
				checks.push(
					check(
						"reopened console replays history (msg count > 0)",
						(secondState?.msgCount ?? 0) > 0,
						`msgs=${secondState?.msgCount} (first open had ${firstCount})`,
					),
				);
				checks.push(
					check(
						"replayed history includes pre-close marker",
						secondState?.hasMarker === true,
						`hasMarker=${secondState?.hasMarker}`,
					),
				);
				return { detail: "close → reopen replay", checks };
			} finally {
				// Never leak an open console — a leftover surface would be picked
				// up as `preExisting` by the next run and skew open timing.
				// `closeSurfaceSettled` also waits out the open-retry window so
				// a pending requestOpenExtension cannot resurrect it.
				await closeSurfaceSettled(
					ctx,
					(s) => s.kind === "debug-console" || s.surfaceId.includes("debug"),
					() => closeSurface(ctx),
				);
			}
		},
	},
	{
		uc: "UC-G03",
		title: "operation worker verify: spawn → accept → result → exit",
		precondition: async (ctx) => {
			const typed = ctx as E2EContext;
			try {
				const panel = await typed.requireSurface({ surfaceId: "panel-1" });
				const present = await typed.evalJs(
					panel,
					`typeof globalThis.__TY_PLUS_OPERATION_WORKER_VERIFY__`,
				);
				return present === "function"
					? null
					: "dev-only probe absent (requires development-unsigned build)";
			} catch (error) {
				return `precondition failed: ${error instanceof Error ? error.message : String(error)}`;
			}
		},
		async run(ctx: E2EContext) {
			const checks: ReturnType<typeof check>[] = [];
			const panel = await ctx.requireSurface({ surfaceId: "panel-1" });
			const result = (await ctx.evalJs(
				panel,
				`(async () => {
					const fn = globalThis.__TY_PLUS_OPERATION_WORKER_VERIFY__;
					if (typeof fn !== "function") return { missing: true };
					return await fn();
				})()`,
				130_000,
			)) as {
				ok?: boolean;
				error?: string;
				rowCount?: number;
				warningCount?: number;
				progressStages?: string[];
				worker?: {
					accepted?: boolean;
					finalResponse?: boolean;
					stdoutEof?: boolean;
					closeExitCode?: number | null;
					pid?: number;
					artifactSha256?: string;
				};
			};
			await ctx.writeEvidence("uc-g03-operation-worker.json", result);
			if (result?.ok !== true) {
				checks.push(
					check(
						"operation worker verify returned ok",
						false,
						`error=${result?.error ?? "none"}`,
					),
				);
				return { detail: "worker verify failed", checks };
			}
			const worker = result.worker ?? {};
			checks.push(
				check(
					"rowCount > 0",
					(result.rowCount ?? 0) > 0,
					`rows=${result.rowCount}`,
				),
				check(
					"progress stages reach finished",
					result.progressStages?.at(-1) === "finished",
					(result.progressStages ?? []).join(">"),
				),
				check(
					"worker accepted + final response + stdout EOF + exit 0",
					worker.accepted === true &&
						worker.finalResponse === true &&
						worker.stdoutEof === true &&
						worker.closeExitCode === 0,
					`accepted=${worker.accepted} final=${worker.finalResponse} eof=${worker.stdoutEof} exit=${worker.closeExitCode}`,
				),
			);
			return {
				detail: `worker pid=${worker.pid} sha=${String(worker.artifactSha256 ?? "").slice(0, 12)}`,
				checks,
				evidence: ["uc-g03-operation-worker.json"],
			};
		},
	},
];
