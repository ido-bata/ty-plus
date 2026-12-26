import { createLogger } from "@/management/debug/logger";
import {
	buildDeleteScript,
	buildGetScript,
	buildLockAcquireScript,
	buildLockReleaseScript,
	buildMaxSetScript,
	buildSetScript,
} from "@/management/storage/extendscript/cep.ext";

const cepStorageLog = createLogger("workspace");

const sharedMemoryStore = new Map<string, unknown>();

const escapeScriptString = (value: string) =>
	value
		.replaceAll("\\", "\\\\")
		.replaceAll("'", "\\'")
		.replaceAll("\r", "\\r")
		.replaceAll("\n", "\\n")
		.replaceAll(" ", "\\u2028")
		.replaceAll(" ", "\\u2029");

interface CepWindowWithEvalScript {
	__adobe_cep__?: {
		evalScript?: (script: string, callback: (result: string) => void) => void;
	};
	CSInterface?: new () => {
		evalScript: (script: string, callback: (result: string) => void) => void;
	};
}

const getEvalScript = (win: Window) => {
	const cepWindow = win as unknown as CepWindowWithEvalScript;
	const fromAdobeCep = cepWindow.__adobe_cep__?.evalScript;
	if (typeof fromAdobeCep === "function") {
		return fromAdobeCep.bind(cepWindow.__adobe_cep__);
	}

	if (cepWindow.CSInterface) {
		const cs = new cepWindow.CSInterface();
		if (typeof cs.evalScript === "function") {
			return cs.evalScript.bind(cs);
		}
	}

	return null;
};

/** Whether the ExtendScript bridge is available in the CEP host (false in Vite preview etc.) */
export const cepEvalScriptAvailable = (win: Window): boolean =>
	getEvalScript(win) !== null;

/**
 * The ExtendScript engine is shared session-wide and single-threaded on
 * the AE main thread: every surface's `evalScript` serializes behind the
 * same queue, and a timed-out call still executes host-side (the JS-side
 * timeout cannot cancel it). The old 500ms default was calibrated for an
 * idle host; under the post-boot/reload backlog it produced timeout
 * storms that amplified the very queue they were timing out on. 2s gives
 * queued storage round-trips room to complete.
 */
const DEFAULT_CEP_EVAL_TIMEOUT_MS = 2_000;

/** Long enough for host `confirm` / `prompt` / `alert` while the user decides. */
export const CEP_INTERACTIVE_DIALOG_TIMEOUT_MS = 10 * 60 * 1000;

export type RunCepEvalScriptOptions = {
	timeoutMs?: number;
};

/**
 * Per-realm evalScript transport metrics (Issue #1061 diagnostics).
 *
 * The ExtendScript queue/lock stalls behind the shared engine could only
 * be inferred before: callers saw "CEP evalScript timeout" with no
 * visibility into how deep the queue was. These counters make the backlog
 * measurable — issued/completed/timed-out calls, in-flight depth, latency
 * distribution — readable over CDP as `window.__tyPlusEvalScriptStats`
 * and summarized in the debug log on timeout.
 */
export type CepEvalScriptStats = {
	issued: number;
	completed: number;
	timedOut: number;
	inFlight: number;
	maxInFlight: number;
	totalMs: number;
	maxMs: number;
	slowCount: number;
	recentMs: number[];
};

/** Latency above this counts as "slow" — near the old 500ms default. */
const EVAL_SCRIPT_SLOW_MS = 250;
const EVAL_SCRIPT_RECENT_LIMIT = 16;

const evalScriptStats = new WeakMap<Window, CepEvalScriptStats>();

const statsFor = (win: Window): CepEvalScriptStats => {
	let stats = evalScriptStats.get(win);
	if (!stats) {
		stats = {
			issued: 0,
			completed: 0,
			timedOut: 0,
			inFlight: 0,
			maxInFlight: 0,
			totalMs: 0,
			maxMs: 0,
			slowCount: 0,
			recentMs: [],
		};
		evalScriptStats.set(win, stats);
	}
	return stats;
};

const publishEvalScriptStats = (win: Window): void => {
	const stats = statsFor(win);
	(
		win as Window & { __tyPlusEvalScriptStats?: CepEvalScriptStats }
	).__tyPlusEvalScriptStats = { ...stats, recentMs: [...stats.recentMs] };
};

const recordEvalScriptSettle = (
	win: Window,
	outcome: "completed" | "timed-out",
	durationMs: number,
): void => {
	const stats = statsFor(win);
	stats.inFlight = Math.max(0, stats.inFlight - 1);
	if (outcome === "completed") {
		stats.completed += 1;
		stats.totalMs += durationMs;
		stats.maxMs = Math.max(stats.maxMs, durationMs);
		stats.recentMs.push(durationMs);
		if (stats.recentMs.length > EVAL_SCRIPT_RECENT_LIMIT) {
			stats.recentMs.shift();
		}
		if (durationMs >= EVAL_SCRIPT_SLOW_MS) {
			stats.slowCount += 1;
		}
	} else {
		stats.timedOut += 1;
	}
	publishEvalScriptStats(win);
};

/** Snapshot of this realm's evalScript transport counters (tests/CDP). */
export const getCepEvalScriptStats = (win: Window): CepEvalScriptStats => {
	const stats = statsFor(win);
	return { ...stats, recentMs: [...stats.recentMs] };
};

/** For ExtendScript execution from other modules (theme files etc.) */
export const runCepEvalScript = (
	win: Window,
	script: string,
	options?: RunCepEvalScriptOptions,
) =>
	new Promise<string>((resolve, reject) => {
		const evalScript = getEvalScript(win);
		if (!evalScript) {
			reject(new Error("CEP evalScript not available"));
			return;
		}

		const timeoutMs = options?.timeoutMs ?? DEFAULT_CEP_EVAL_TIMEOUT_MS;
		const stats = statsFor(win);
		stats.issued += 1;
		stats.inFlight += 1;
		stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
		publishEvalScriptStats(win);
		const startedAt = Date.now();

		let settled = false;
		let timeoutId: ReturnType<typeof setTimeout> | undefined;
		if (timeoutMs > 0) {
			timeoutId = setTimeout(() => {
				if (settled) return;
				settled = true;
				recordEvalScriptSettle(win, "timed-out", Date.now() - startedAt);
				// The host-side script still runs to completion — the timeout
				// only abandons the JS-side wait. Log the queue depth so a
				// backlog is visible in the debug console instead of only
				// surfacing as repeated bare timeouts. Throttled: under a
				// real backlog every call times out and an unthrottled warn
				// would flood the log bus the diagnostics depend on.
				const after = statsFor(win);
				if (after.timedOut === 1 || after.timedOut % 10 === 0) {
					cepStorageLog.warn("[ty-plus] evalScript timed out", {
						context: {
							timeoutMs,
							inFlight: after.inFlight,
							maxInFlight: after.maxInFlight,
							timedOut: after.timedOut,
							issued: after.issued,
							recentMs: after.recentMs.slice(-5),
						},
					});
				}
				reject(new Error("CEP evalScript timeout"));
			}, timeoutMs);
		}

		evalScript(script, (result: string) => {
			if (settled) return;
			settled = true;
			if (timeoutId !== undefined) {
				clearTimeout(timeoutId);
			}
			recordEvalScriptSettle(win, "completed", Date.now() - startedAt);
			// Issue #71: some CEP hosts invoke the evalScript callback with a
			// DOM Event (or another non-string) instead of the script result.
			// Resolve as "null" — the same fallback `result ?? "null"` already
			// uses — so the raw value cannot leak into JSON.parse callers.
			const value: unknown = result;
			if (typeof value !== "string") {
				cepStorageLog.warn(
					"[ty-plus] evalScript callback returned a non-string result",
					{
						context: {
							resultKind:
								typeof Event !== "undefined" && value instanceof Event
									? `Event[${value.type}]`
									: value === null
										? "null"
										: typeof value,
						},
					},
				);
				resolve("null");
				return;
			}
			resolve(value);
		});
	});

export const setCepSharedData = async (
	win: Window,
	key: string,
	value: unknown,
) => {
	if (cepEvalScriptAvailable(win)) {
		const serialized = escapeScriptString(JSON.stringify(value));
		await runCepEvalScript(
			win,
			buildSetScript(escapeScriptString(key), serialized),
		);
		return;
	}
	sharedMemoryStore.set(key, value);
};

export const getCepSharedData = async <T>(
	win: Window,
	key: string,
): Promise<T | null> => {
	if (cepEvalScriptAvailable(win)) {
		const result = await runCepEvalScript(
			win,
			buildGetScript(escapeScriptString(key)),
		);
		if (!result || result === "null") {
			return null;
		}
		return JSON.parse(result) as T;
	}
	const value = sharedMemoryStore.get(key);
	return (value ?? null) as T | null;
};

export const deleteCepSharedData = async (win: Window, key: string) => {
	if (cepEvalScriptAvailable(win)) {
		await runCepEvalScript(win, buildDeleteScript(escapeScriptString(key)));
		return;
	}
	sharedMemoryStore.delete(key);
};

/**
 * Issue #151 round-5: atomic monotonic-max write of a numeric shared
 * value. Reads the existing entry, computes `max(existing, incoming)`,
 * persists the result, and returns the new value as a number — all in
 * a single ExtendScript `evalScript` round trip. Because the
 * ExtendScript engine is single-threaded and `evalScript` calls are
 * serialized on the AE main thread, no other JS surface can interleave
 * between the read and the write.
 *
 * Returns `null` when the input is not a finite non-negative number,
 * or when the ExtendScript layer reports an `invalid_input` failure
 * (the helper is best-effort: callers MUST treat `null` as "no change"
 * and continue).
 *
 * The in-memory `sharedMemoryStore` fallback (Vite preview, browser
 * unit tests) emulates the atomic block with a single-slot JS-side
 * mutex: it serializes the read-max-write on the JS event loop so the
 * invariant holds in unit tests too.
 */
export const setCepSharedDataMax = async (
	win: Window,
	key: string,
	incoming: number,
): Promise<number | null> => {
	if (!Number.isFinite(incoming) || incoming < 0) return null;
	if (cepEvalScriptAvailable(win)) {
		const result = await runCepEvalScript(
			win,
			buildMaxSetScript(
				escapeScriptString(key),
				escapeScriptString(String(incoming)),
			),
		);
		const parsed = parseMaxSetResult(result);
		return parsed.ok ? parsed.value : null;
	}
	// Fallback path: serialize on the JS event loop using a single-slot
	// mutex. `runAtomicMax` chains the read-max-write inside a single
	// async tick so no other `setCepSharedDataMax` call can interleave.
	return runAtomicMax(key, incoming);
};

type MaxSetResult =
	| { ok: true; value: number; previous: number | null }
	| { ok: false };

/**
 * Issue #106: cross-surface mutex over the ExtendScript shared store.
 *
 * `theme.css` is one file under the managed root, but every CEP surface
 * (panels, modeless dialogs) has its own JS realm — a per-`Window` queue
 * cannot serialize read-modify-write across them. The ExtendScript engine
 * IS shared: all surfaces resolve to the same global scope, and each
 * `evalScript` block runs atomically on the AE main thread. The acquire
 * script therefore performs check-and-set in a single round trip, which
 * is what makes the mutex real rather than a file lock.
 *
 * `owner` must be unique per acquisition; `staleMs` bounds how long a
 * dead holder's lock blocks others before takeover.
 */
type CepSharedLockStatus = "acquired" | "held";

export const tryAcquireCepSharedLock = async (
	win: Window,
	key: string,
	owner: string,
	staleMs: number,
): Promise<CepSharedLockStatus> => {
	if (cepEvalScriptAvailable(win)) {
		const result = await runCepEvalScript(
			win,
			buildLockAcquireScript(
				escapeScriptString(key),
				escapeScriptString(owner),
				staleMs,
			),
		);
		return result.trim() === "acquired" ? "acquired" : "held";
	}
	// In-memory fallback (Vite preview / unit tests): the check-and-set
	// below runs synchronously on the JS event loop, so it is atomic
	// within this realm — the same guarantee the evalScript block gives
	// across surfaces in the CEP host.
	const now = Date.now();
	const current = sharedMemoryStore.get(key);
	if (current && typeof current === "object") {
		const record = current as { owner?: unknown; at?: unknown };
		const heldAt = typeof record.at === "number" ? record.at : 0;
		if (record.owner !== owner && now - heldAt < staleMs) {
			return "held";
		}
	}
	sharedMemoryStore.set(key, { owner, at: now });
	return "acquired";
};

/**
 * Owner-checked release. Best-effort by contract: a missed release is
 * recovered by the stale timeout, so transport failures are swallowed
 * rather than masking the caller's result.
 */
export const releaseCepSharedLock = async (
	win: Window,
	key: string,
	owner: string,
): Promise<void> => {
	try {
		if (cepEvalScriptAvailable(win)) {
			await runCepEvalScript(
				win,
				buildLockReleaseScript(
					escapeScriptString(key),
					escapeScriptString(owner),
				),
			);
			return;
		}
		const current = sharedMemoryStore.get(key);
		if (
			current &&
			typeof current === "object" &&
			(current as { owner?: unknown }).owner === owner
		) {
			sharedMemoryStore.delete(key);
		}
	} catch {
		/* stale timeout recovers a missed release */
	}
};

const parseMaxSetResult = (raw: string): MaxSetResult => {
	const normalized = typeof raw === "string" ? raw.trim() : "";
	if (!normalized) return { ok: false };
	try {
		const obj = JSON.parse(normalized) as {
			ok?: boolean;
			value?: unknown;
		};
		if (
			obj.ok === true &&
			typeof obj.value === "number" &&
			Number.isFinite(obj.value)
		) {
			return { ok: true, value: obj.value, previous: null };
		}
		return { ok: false };
	} catch {
		return { ok: false };
	}
};

// Single-slot mutex for the in-memory fallback path. The promise chain
// guarantees that the read-max-write sequence runs to completion before
// the next `setCepSharedDataMax` invocation sees the store, emulating
// the ExtendScript-side atomic block for unit tests.
let _atomicMaxTail: Promise<unknown> = Promise.resolve();
const runAtomicMax = async (
	key: string,
	incoming: number,
): Promise<number | null> => {
	const next = _atomicMaxTail.then(async () => {
		const existing = sharedMemoryStore.get(key);
		const existingNum =
			typeof existing === "number" && Number.isFinite(existing) && existing >= 0
				? existing
				: null;
		const updated =
			existingNum === null || existingNum === undefined
				? incoming
				: Math.max(existingNum, incoming);
		sharedMemoryStore.set(key, updated);
		return updated;
	});
	// Swallow rejections so a single failed write does not poison the
	// chain for subsequent callers. We capture the rejection by
	// chaining a `.catch` that re-raises, and we replace the tail
	// with `next.catch(() => null)` so the chain keeps draining.
	_atomicMaxTail = next.catch(() => null);
	return next;
};

/**
 * Issue #151 round-5: exported so the round-5 race tests can reset the
 * in-memory `sharedMemoryStore` between scenarios. The test-only
 * helper is gated behind a clear name (`reset…ForTest`) so
 * production code cannot accidentally call it.
 */
export const resetCepSharedDataForTest = (): void => {
	sharedMemoryStore.clear();
	_atomicMaxTail = Promise.resolve();
};
