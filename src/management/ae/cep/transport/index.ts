import { tyPlusExtensionId } from "@/management/ae/cep/bridge/extension-id";
import { createLogger } from "@/management/debug/logger";
import {
	SHELL_CHANNELS,
	type SurfaceLifecyclePayload,
	type SurfaceMessageEnvelope,
	type SurfaceOpenPayload,
	type SurfaceTransport,
} from "@/management/workspace/surface/contract";

/**
 * APPLICATION-scoped CEP event type. Avoid ":" in the type string  Esome hosts
 * mishandle it; use reverse-DNS dots only (Adobe cookbook pattern).
 */
const SURFACE_MESSAGE_EVENT = "com.typlus.surfaceMessage";

type CepDispatchEvent = {
	type: string;
	scope?: string;
	appId?: string | null;
	extensionId?: string | null;
	data: string;
};

type CepAdobeInterface = {
	addEventListener?: (
		type: string,
		handler: (event: { data: string }) => void,
		obj?: unknown,
	) => void;
	removeEventListener?: (
		type: string,
		handler: (event: { data: string }) => void,
		obj?: unknown,
	) => void;
	dispatchEvent?: (event: CepDispatchEvent) => void;
	getArguments?: () => string;
	requestOpenExtension?: (extensionId: string, params: string) => void;
};

type CepCsInstance = {
	addEventListener?: (
		type: string,
		handler: (event: { data: string }) => void,
		obj?: unknown,
	) => void;
	removeEventListener?: (
		type: string,
		handler: (event: { data: string }) => void,
		obj?: unknown,
	) => void;
	dispatchEvent?: (event: CepDispatchEvent) => void;
	getArguments?: () => string | null;
	requestOpenExtension?: (extensionId: string, params: string) => void;
	/** CSInterface: returns parsed host environment (includes appId). */
	["getHostEnvironment"]?: () => unknown;
	getApplicationID?: () => string;
	getExtensionID?: () => string;
};

type CepCsFactory = new () => CepCsInstance;
type CepEventFactory = new (
	type: string,
	scope: string,
	appId?: string | null,
	extensionId?: string | null,
) => CepDispatchEvent;

const getAdobeHost = (win: Window): CepAdobeInterface | undefined =>
	(win as unknown as { __adobe_cep__?: CepAdobeInterface }).__adobe_cep__;

const getCsFactory = (win: Window): CepCsFactory | undefined =>
	(win as unknown as { CSInterface?: CepCsFactory }).CSInterface;

const getCsEventFactory = (win: Window): CepEventFactory | undefined =>
	(win as unknown as { CSEvent?: CepEventFactory }).CSEvent;

const extractEventDataString = (ev: unknown): string | null => {
	if (!ev || typeof ev !== "object") return null;
	const raw = (ev as { data?: unknown }).data;
	if (typeof raw === "string") return raw;
	if (raw && typeof raw === "object") {
		try {
			return JSON.stringify(raw);
		} catch {
			return null;
		}
	}
	return null;
};

const SURFACE_MESSAGE_KINDS = new Set(["request", "response", "publish"]);
const SHELL_CHANNEL_SET = new Set<string>(Object.values(SHELL_CHANNELS));
const SURFACE_ID_PATTERN =
	/^(?:panel-[1-5]|dialog-[a-z0-9-]+|debug-console|onboarding)$/;

/**
 * Strict envelope validator used by both `publish` (no-op here) and
 * `subscribe` (drops invalid payloads). Exported so tests can verify
 * that `SHELL_CHANNELS.debug` is in the accepted channel set (Issue
 * #129 regression).
 */
/** @public */
export const isSurfaceMessageEnvelope = (
	value: unknown,
): value is SurfaceMessageEnvelope => {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const envelope = value as Record<string, unknown>;
	return (
		typeof envelope.messageId === "string" &&
		envelope.messageId.length > 0 &&
		typeof envelope.channel === "string" &&
		SHELL_CHANNEL_SET.has(envelope.channel) &&
		typeof envelope.kind === "string" &&
		SURFACE_MESSAGE_KINDS.has(envelope.kind) &&
		typeof envelope.sourceSurfaceId === "string" &&
		SURFACE_ID_PATTERN.test(envelope.sourceSurfaceId) &&
		typeof envelope.createdAt === "number" &&
		Number.isFinite(envelope.createdAt) &&
		envelope.createdAt > 0
	);
};

// ── Subscriber failure diagnostics (Issue #71) ─────────────────────────────
//
// Issue #139 deliberately lets subscriber exceptions propagate out of the
// CEP `dispatchEvent` listener so they reach the host's "Uncaught" path
// instead of being swallowed. On some CEP hosts that path reports the
// thrown value opaquely — "Uncaught [object Event]" — with no stack and no
// `window.onerror` / `unhandledrejection` delivery, so the failure is
// undiagnosable. Before rethrowing we record a bounded diagnostic on the
// canonical log bus naming the channel, the envelope and the thrown value.
//
// The policy mirrors the interceptor's transport-failure policy (Issue
// #138): a recursion guard plus a per-module-load budget. Logging a
// subscriber failure publishes a log envelope, which can dispatch back
// into this same listener — without the guard a persistently throwing
// subscriber would recurse log → publish → throw → log forever.
const transportLog = createLogger("workspace");
const TRANSPORT_SUBSCRIBER_LOG_BUDGET = 5;
let _transportSubscriberFailureCount = 0;
let _inTransportSubscriberDiagnostic = false;

/** Short, secret-free description of a thrown value for the diagnostic. */
const describeThrownValue = (error: unknown): string => {
	if (error instanceof Error) {
		return `${error.name}: ${error.message.slice(0, 160)}`;
	}
	if (typeof Event !== "undefined" && error instanceof Event) {
		return `${error.constructor?.name ?? "Event"}[${error.type}]`;
	}
	return String(error).slice(0, 160);
};

const reportSubscriberFailure = (
	envelope: SurfaceMessageEnvelope,
	error: unknown,
): void => {
	_transportSubscriberFailureCount += 1;
	if (_inTransportSubscriberDiagnostic) return;
	if (_transportSubscriberFailureCount > TRANSPORT_SUBSCRIBER_LOG_BUDGET) {
		return;
	}
	_inTransportSubscriberDiagnostic = true;
	try {
		transportLog.warn("surface transport subscriber threw", {
			action: "transport:subscriber-error",
			context: {
				channel: envelope.channel,
				kind: envelope.kind,
				sourceSurfaceId: envelope.sourceSurfaceId,
				messageId: envelope.messageId,
				thrown: describeThrownValue(error),
				stackHead:
					error instanceof Error
						? error.stack?.split("\n")[1]?.trim().slice(0, 200)
						: undefined,
				suppressedAfter: TRANSPORT_SUBSCRIBER_LOG_BUDGET,
			},
		});
	} finally {
		_inTransportSubscriberDiagnostic = false;
	}
};

/**
 * Test-only reset for the subscriber-failure budget, mirroring
 * `resetTransportDiagnosticsForTest` in the console interceptor.
 * Production code MUST NOT call this — the budget is the anti-flood
 * mechanism.
 */
/** @testonly */
export const resetTransportSubscriberDiagnosticsForTest = (): void => {
	_transportSubscriberFailureCount = 0;
	_inTransportSubscriberDiagnostic = false;
};

const createSurfaceLink = (win: Window): SurfaceTransport => {
	const addListener = (handler: (event: { data: string }) => void) => {
		const wrapped = (ev: unknown) => {
			const data = extractEventDataString(ev);
			if (data === null || data.length === 0) return;
			handler({ data });
		};

		const csFactory = getCsFactory(win);
		if (csFactory) {
			const cs = new csFactory();
			cs.addEventListener?.(SURFACE_MESSAGE_EVENT, wrapped, null);
			return () =>
				cs.removeEventListener?.(SURFACE_MESSAGE_EVENT, wrapped, null);
		}

		getAdobeHost(win)?.addEventListener?.(SURFACE_MESSAGE_EVENT, wrapped, null);
		return () =>
			getAdobeHost(win)?.removeEventListener?.(
				SURFACE_MESSAGE_EVENT,
				wrapped,
				null,
			);
	};

	return {
		async publish(message: SurfaceMessageEnvelope) {
			const payload = JSON.stringify(message);
			const csFactory = getCsFactory(win);
			const eventFactory = getCsEventFactory(win);
			const scopes = ["APPLICATION", "GLOBAL"] as const;
			if (csFactory) {
				const cs = new csFactory();
				const appId = cs.getApplicationID?.() ?? null;
				// Issue #67: CEP rejects dispatchEvent with
				// `PlugPlugErrorCode_invalidParam` when extensionId is empty.
				// The sender's own extension id is required on every scope.
				const extensionId = cs.getExtensionID?.() ?? null;
				for (const scope of scopes) {
					const event: CepDispatchEvent = eventFactory
						? new eventFactory(SURFACE_MESSAGE_EVENT, scope, appId, extensionId)
						: {
								type: SURFACE_MESSAGE_EVENT,
								scope,
								appId,
								extensionId,
								data: "",
							};
					event.data = payload;
					cs.dispatchEvent?.(event);
				}
				return;
			}

			for (const scope of scopes) {
				getAdobeHost(win)?.dispatchEvent?.({
					type: SURFACE_MESSAGE_EVENT,
					scope,
					data: payload,
				});
			}
		},
		subscribe(handler: (message: SurfaceMessageEnvelope) => void) {
			return addListener((event) => {
				let parsed: unknown;
				try {
					parsed = JSON.parse(event.data);
				} catch {
					/* invalid payload */
					return;
				}
				if (!isSurfaceMessageEnvelope(parsed)) {
					return;
				}
				// issue 139: handler errors must not be swallowed here — a
				// throwing subscriber (e.g. preset placement merge) used to fail
				// silently, which made drops "not place" with zero diagnostics.
				// Letting the error propagate surfaces it through the global
				// error path instead of eating it inside the transport.
				// Issue #71: record a bounded diagnostic first — on CEP hosts
				// the propagated value can surface only as "Uncaught
				// [object Event]" with no other trace.
				try {
					handler(parsed);
				} catch (error) {
					reportSubscriberFailure(parsed, error);
					throw error;
				}
			});
		},
	};
};

export { createSurfaceLink as createCepSurfaceTransport };

const nextLifecycleMessageId = (): string => {
	if (
		typeof crypto !== "undefined" &&
		typeof crypto.randomUUID === "function"
	) {
		return crypto.randomUUID();
	}
	return `lc-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
};

const isSurfaceLifecyclePayload = (
	payload: unknown,
): payload is SurfaceLifecyclePayload =>
	typeof payload === "object" &&
	payload !== null &&
	((payload as SurfaceLifecyclePayload).event === "ready" ||
		(payload as SurfaceLifecyclePayload).event === "closing" ||
		(payload as SurfaceLifecyclePayload).event === "parked" ||
		(payload as SurfaceLifecyclePayload).event === "evict") &&
	typeof (payload as SurfaceLifecyclePayload).extensionId === "string" &&
	(payload as SurfaceLifecyclePayload).extensionId.length > 0;

const isSurfaceReadyPayload = (
	payload: unknown,
): payload is SurfaceLifecyclePayload & { event: "ready" } =>
	isSurfaceLifecyclePayload(payload) &&
	(payload as SurfaceLifecyclePayload).event === "ready";

/**
 * Issue #893: a modeless surface announces itself once its document has
 * booted and rendered. Openers subscribe via `subscribeSurfaceReady` and stop
 * their resend bursts early instead of firing the full blind retry schedule.
 *
 * `sourceSurfaceId` must satisfy the envelope validator's surface-id pattern;
 * callers pass the resolved surface id (`dialog-*`, `debug-console`, preset
 * tool surface id). If a surface cannot produce a valid id the envelope is
 * dropped by receivers and openers simply keep retrying to their cap — the
 * pre-#893 behaviour.
 */
const publishSurfaceLifecycle = (
	win: Window,
	event: SurfaceLifecyclePayload["event"],
	ids: { extensionId: string; surfaceId: string },
): void => {
	const extensionId = ids.extensionId.trim();
	const surfaceId = ids.surfaceId.trim();
	if (!extensionId || !surfaceId) {
		return;
	}
	try {
		void createSurfaceLink(win).publish({
			messageId: nextLifecycleMessageId(),
			channel: SHELL_CHANNELS.surfaceLifecycle,
			kind: "publish",
			sourceSurfaceId: surfaceId,
			createdAt: Date.now(),
			payload: {
				event,
				extensionId,
				surfaceId,
			},
		});
	} catch {
		/* lifecycle announce is best-effort; never break boot */
	}
};

/** @public */
export const announceSurfaceReady = (
	win: Window,
	ids: { extensionId: string; surfaceId: string },
): void => publishSurfaceLifecycle(win, "ready", ids);

/**
 * Issue #904: a modeless surface announces teardown so openers defer
 * `requestOpenExtension` until the host finishes destroying the previous
 * CEP browser process for the same extensionId. Prefer
 * `installSurfaceClosingAnnounce`, which fires while the surface is still
 * able to dispatch (CEP drops publishes during unload).
 */
/** @public */
export const announceSurfaceClosing = (
	win: Window,
	ids: { extensionId: string; surfaceId: string },
): void => publishSurfaceLifecycle(win, "closing", ids);

/**
 * Issue #918: a keep-alive surface announces that it parked (hid itself
 * instead of tearing down). Openers do not need to defer respawns for a
 * parked surface — the host refocuses it in place — but the event keeps
 * lifecycle observability complete and lets future pool-aware openers
 * prefer parked slots.
 */
const announceSurfaceParked = (
	win: Window,
	ids: { extensionId: string; surfaceId: string },
): void => publishSurfaceLifecycle(win, "parked", ids);

const READY_ANNOUNCE_RETRY_MS = [250, 1000, 3000, 8000] as const;

/**
 * CEP drops `dispatchEvent` calls issued before the surface's event channel
 * is live — verified on AE2027/Win where boot-time publishes never reach
 * peers while post-load publishes do. Announce `ready` on `load` (or
 * immediately when the document is already complete) plus a bounded retry
 * schedule; receivers treat repeats idempotently. Without a delivered
 * `ready`, openers run their full resend burst and every extra
 * `requestOpenExtension` widens the respawn race window.
 */
export const scheduleSurfaceReadyAnnounces = (
	win: Window,
	ids: { extensionId: string; surfaceId: string },
): (() => void) => {
	const timers = new Set<ReturnType<typeof setTimeout>>();
	let cancelled = false;
	const fire = (): void => {
		if (!cancelled) {
			announceSurfaceReady(win, ids);
		}
	};
	const scheduleRetries = (): void => {
		if (typeof globalThis.setTimeout !== "function") {
			return;
		}
		for (const ms of READY_ANNOUNCE_RETRY_MS) {
			const id = globalThis.setTimeout(() => {
				timers.delete(id);
				fire();
			}, ms);
			timers.add(id);
		}
	};
	const onLoad = (): void => {
		win.removeEventListener("load", onLoad);
		fire();
		scheduleRetries();
	};
	if (win.document?.readyState === "complete") {
		fire();
		scheduleRetries();
	} else {
		win.addEventListener("load", onLoad);
	}
	return () => {
		cancelled = true;
		win.removeEventListener("load", onLoad);
		for (const id of timers) {
			globalThis.clearTimeout(id);
		}
		timers.clear();
	};
};

const CLOSING_ANNOUNCE_DEDUPE_MS = 500;

/**
 * CEP also drops `dispatchEvent` during unload, so a `pagehide`-only
 * announce never reaches openers (verified on AE2027/Win). Announce
 * `closing` on `beforeunload` and via a `window.close` wrapper — both fire
 * while the surface is still alive — with `pagehide` kept as a last-ditch
 * path for host-initiated teardown. Repeats inside the dedupe window
 * collapse to one publish.
 */
export const installSurfaceClosingAnnounce = (
	win: Window,
	resolveIds: () => { extensionId: string; surfaceId: string },
): (() => void) => {
	let lastAnnounceAt = 0;
	const fire = (): void => {
		const now = Date.now();
		if (now - lastAnnounceAt < CLOSING_ANNOUNCE_DEDUPE_MS) {
			return;
		}
		lastAnnounceAt = now;
		announceSurfaceClosing(win, resolveIds());
	};
	win.addEventListener("beforeunload", fire);
	win.addEventListener("pagehide", fire);
	const originalClose = win.close;
	const wrappedClose = (): void => {
		fire();
		originalClose.call(win);
	};
	try {
		win.close = wrappedClose;
	} catch {
		/* read-only close binding: beforeunload/pagehide still cover */
	}
	return () => {
		win.removeEventListener("beforeunload", fire);
		win.removeEventListener("pagehide", fire);
		if (win.close === wrappedClose) {
			win.close = originalClose;
		}
	};
};

// ── Keep-alive modeless surfaces (Issue #918) ──────────────────────────────
//
// CEPHtmlEngine crashes inside libcef on surface spawn/teardown races
// (ae-a8n#483 family). Verified on AE2027/macOS: hiding a live surface via
// `documentElement.style.visibility = "hidden"` keeps its CEF process, JS
// context and CDP endpoint alive, and a later `requestOpenExtension` makes
// the host refocus the SAME surface instead of respawning it. Keep-alive
// surfaces therefore replace the open/close process cycle with a
// hide/show state transition, removing the crash exposure window entirely.
//
// `requestOpenExtension` params only reach `getArguments()` at boot, so a
// parked surface would reopen with stale params. Openers additionally
// publish the params on `SHELL_CHANNELS.surfaceOpen`; the surface applies
// them, remounts its dialog body and restores visibility.

/** Latest open params delivered out-of-band for a keep-alive surface. */
const openParamsOverrides = new WeakMap<Window, Record<string, unknown>>();

/**
 * Records the params of the most recent open for `win`. `readCepOpenParams`
 * prefers this over `getArguments()` so a remounted dialog body sees the
 * params of THIS open, not the ones the surface originally booted with.
 */
export const setCepOpenParamsOverride = (
	win: Window,
	params: Record<string, unknown>,
): void => {
	openParamsOverrides.set(win, params);
};

const isSurfaceOpenPayload = (
	payload: unknown,
): payload is SurfaceOpenPayload =>
	typeof payload === "object" &&
	payload !== null &&
	typeof (payload as SurfaceOpenPayload).extensionId === "string" &&
	(payload as SurfaceOpenPayload).extensionId.length > 0 &&
	typeof (payload as SurfaceOpenPayload).params === "object" &&
	(payload as SurfaceOpenPayload).params !== null &&
	!Array.isArray((payload as SurfaceOpenPayload).params) &&
	((payload as SurfaceOpenPayload).openSeq === undefined ||
		typeof (payload as SurfaceOpenPayload).openSeq === "number");

/**
 * Publishes open params on `SHELL_CHANNELS.surfaceOpen` so a parked
 * keep-alive surface for `extensionId` can apply them on refocus. The
 * envelope is addressed via `targetSurfaceId = extensionId` (same convention
 * as the preset tool-open bus). `sourceSurfaceId` reuses the caller's
 * `openerSurfaceId` param when it satisfies the surface-id pattern;
 * otherwise `panel-1` keeps the envelope valid — receivers only match on
 * `payload.extensionId`/`targetSurfaceId`, never on the source.
 */
const publishModelessOpenParams = (
	win: Window,
	input: { extensionId: string; params: Record<string, unknown> },
): void => {
	const extensionId = input.extensionId.trim();
	if (!extensionId) {
		return;
	}
	const opener = input.params.openerSurfaceId;
	const sourceSurfaceId =
		typeof opener === "string" && SURFACE_ID_PATTERN.test(opener.trim())
			? opener.trim()
			: "panel-1";
	try {
		void createSurfaceLink(win).publish({
			messageId: nextLifecycleMessageId(),
			channel: SHELL_CHANNELS.surfaceOpen,
			kind: "publish",
			sourceSurfaceId,
			targetSurfaceId: extensionId,
			createdAt: Date.now(),
			payload: {
				extensionId,
				params: input.params,
				// Epoch-ms generation: comparable across opener windows on
				// the same host and monotonic enough for latest-open-wins
				// ordering on the receiving surface (Issue #968).
				openSeq: Date.now(),
			} satisfies SurfaceOpenPayload,
		});
	} catch {
		/* open-params publish is best-effort; requestOpenExtension still runs */
	}
};

const setSurfaceHidden = (win: Window, hidden: boolean): void => {
	const el = win.document?.documentElement;
	if (!el) {
		return;
	}
	el.style.visibility = hidden ? "hidden" : "";
};

/**
 * Issue #924: a parked surface otherwise lives for the whole session —
 * up to ~13 keep-alive surfaces ≈ ~78 resident CEPHtmlEngine processes.
 * After this idle TTL the surface takes the real teardown path (the
 * pre-wrap `close` binding still runs the closing-announce chain). A
 * close vetoed by an unsaved-changes guard simply leaves the surface
 * parked; the check re-arms so it retries at the next TTL boundary.
 *
 * Sized at 15min (#941): every TTL eviction is a libcef engine
 * destroy+respawn, and devnode churn showed ~40% of destroys fault in
 * libcef+0x582d3ad during window teardown (ae-a8n#483 family). Parked
 * reuse is crash-free, so longer idle residency directly reduces crash
 * exposure while still bounding resident engines for abandoned surfaces.
 */
const PARKED_IDLE_TTL_MS = 900_000;

/**
 * Issue #961: window focus fires while the surfaceOpen publish carrying
 * the new open's params is still in flight. The focus fallback must wait
 * long enough for that publish to land, or the stale `openParamsOverrides`
 * snapshot wins the race and the surface remounts with the previous
 * open's params.
 */
const PARKED_FOCUS_OPEN_DELAY_MS = 400;

/**
 * Issue #968: how long after an open is applied a surfaceOpen publish
 * carrying a strictly newer generation may still supersede it. Covers
 * the deferred focus fallback beating an in-flight publish — the
 * fallback can remount with the previous open's params, and the real
 * publish must still win when it lands shortly after. Beyond the
 * window a visible surface keeps the pre-#918 refocus-only semantics.
 */
const OPEN_SUPERSEDE_WINDOW_MS = 2_000;

/**
 * Issue #892 follow-up: bound the number of simultaneously parked
 * keep-alive surfaces. Each parked modeless surface keeps a full CEP
 * browser process tree resident (~0.3-0.7GB RSS on AE2027/macOS); with 5
 * singleton dialogs plus the 8-slot preset-add pool up to ~13 surfaces
 * could park at once (~4.5GB worst case). The cap evicts the
 * least-recently-parked peer through the real close path once the
 * registry exceeds `PARKED_SURFACE_CAP`, so worst-case residency stays
 * bounded while typical multi-dialog use (all 5 singletons + 1 pool
 * slot) is unaffected. An evicted surface simply respawns on its next
 * open — the pre-#918 cold path — so response time regresses only for
 * surfaces beyond the cap.
 */
const PARKED_SURFACE_CAP = 6;

/**
 * Installs keep-alive behaviour on a modeless surface:
 *
 * - `window.close()` parks the surface (hides the document, announces
 *   `parked`) instead of tearing down the CEP browser process. A synthetic
 *   `beforeunload` is dispatched first so `beforeUnloadGuard` handlers can
 *   still veto the close.
 * - `SHELL_CHANNELS.surfaceOpen` publishes addressed to this extensionId
 *   deliver the next open's params; `onOpen` applies them and the surface
 *   restores visibility.
 * - A window `focus` event while hidden is the fallback trigger (covers
 *   hosts that refocus without the bus message arriving); it re-applies the
 *   latest known params.
 * - A surface parked longer than `PARKED_IDLE_TTL_MS` evicts itself via
 *   the real close path so parked processes stay bounded (Issue #924).
 *
 * Real teardown paths (OS window close, AE quit) still fire `pagehide` /
 * `beforeunload` and announce `closing` as before.
 */
export const installModelessKeepAlive = (
	win: Window,
	input: {
		extensionId: string;
		resolveSurfaceId: () => string;
		onOpen: (params: Record<string, unknown>) => void;
	},
): (() => void) => {
	const extensionId = input.extensionId.trim();
	let parked = false;
	let parkIdleTimer: ReturnType<typeof setTimeout> | null = null;
	const originalClose = win.close;
	// extensionId -> park record, fed by surfaceLifecycle broadcasts. Map
	// iteration order is park order, so the first entry is the LRU victim.
	// A peer is removed when its `evict` is published; if that close is
	// vetoed the surface stays parked but uncounted here — peers that did
	// not send the evict still count it, so the cap self-heals on the next
	// lifecycle event.
	const parkedPeers = new Map<string, string>();

	const clearParkIdleTimer = (): void => {
		if (
			parkIdleTimer !== null &&
			typeof globalThis.clearTimeout === "function"
		) {
			globalThis.clearTimeout(parkIdleTimer);
		}
		parkIdleTimer = null;
	};

	const evictParkedSurface = (): void => {
		parkIdleTimer = null;
		if (!parked) {
			return;
		}
		// Re-arm before tearing down: if the real close is vetoed by an
		// unsaved-changes guard the surface stays parked and the check
		// retries at the next TTL boundary.
		if (typeof globalThis.setTimeout === "function") {
			parkIdleTimer = globalThis.setTimeout(
				evictParkedSurface,
				PARKED_IDLE_TTL_MS,
			);
		}
		originalClose.call(win);
	};

	const armParkIdleTimer = (): void => {
		clearParkIdleTimer();
		if (typeof globalThis.setTimeout === "function") {
			parkIdleTimer = globalThis.setTimeout(
				evictParkedSurface,
				PARKED_IDLE_TTL_MS,
			);
		}
	};

	const currentParams = (): Record<string, unknown> =>
		openParamsOverrides.get(win) ??
		(readOpenParams<Record<string, unknown>>(win) as Record<
			string,
			unknown
		> | null) ??
		{};

	// Issue #968: generation of the last applied surfaceOpen publish
	// (epoch ms stamped by the opener). Publishes at or below it are
	// stale redeliveries and must never roll back newer open state.
	let lastOpenSeq = 0;
	let lastOpenAt = 0;

	const applyOpen = (params: Record<string, unknown>, seq?: number): void => {
		parked = false;
		clearParkIdleTimer();
		parkedPeers.delete(extensionId);
		openParamsOverrides.set(win, params);
		setSurfaceHidden(win, false);
		lastOpenAt = Date.now();
		if (seq !== undefined) {
			lastOpenSeq = seq;
		}
		input.onOpen(params);
		announceSurfaceReady(win, {
			extensionId,
			surfaceId: input.resolveSurfaceId(),
		});
	};

	const triggerOpen = (params: Record<string, unknown>): void => {
		// Only a parked surface consumes an open: a visible surface keeps its
		// state on re-open, matching pre-#918 refocus-only behaviour.
		if (!parked) {
			return;
		}
		// The focus fallback re-applies the latest known params without a
		// generation — it belongs to the last applied open's generation,
		// so lastOpenSeq stays unchanged.
		applyOpen(params);
	};

	const enforceParkedCap = (): void => {
		while (parkedPeers.size > PARKED_SURFACE_CAP) {
			let victimExtensionId: string | null = null;
			for (const id of parkedPeers.keys()) {
				if (id !== extensionId) {
					victimExtensionId = id;
					break;
				}
			}
			if (victimExtensionId === null) {
				return;
			}
			const victimSurfaceId = parkedPeers.get(victimExtensionId);
			parkedPeers.delete(victimExtensionId);
			if (victimSurfaceId) {
				publishSurfaceLifecycle(win, "evict", {
					extensionId: victimExtensionId,
					surfaceId: victimSurfaceId,
				});
			}
		}
	};

	const park = (): void => {
		if (parked) {
			return;
		}
		parked = true;
		setSurfaceHidden(win, true);
		const surfaceId = input.resolveSurfaceId();
		announceSurfaceParked(win, {
			extensionId,
			surfaceId,
		});
		parkedPeers.delete(extensionId);
		parkedPeers.set(extensionId, surfaceId);
		enforceParkedCap();
		armParkIdleTimer();
	};

	const wrappedClose = (): void => {
		// Honour beforeunload guards (unsaved-changes veto) before parking.
		try {
			const event = new Event("beforeunload", { cancelable: true });
			const notCancelled = win.dispatchEvent(event);
			if (!notCancelled) {
				return;
			}
		} catch {
			/* dispatch unsupported: park anyway */
		}
		park();
	};
	try {
		win.close = wrappedClose;
	} catch {
		/* read-only close binding: surface simply cannot park via close() */
	}

	const transport = createSurfaceLink(win);
	const onMessage = (envelope: SurfaceMessageEnvelope): void => {
		if (
			envelope.channel === SHELL_CHANNELS.surfaceLifecycle &&
			envelope.kind === "publish" &&
			isSurfaceLifecyclePayload(envelope.payload)
		) {
			const lifecycle = envelope.payload;
			if (lifecycle.event === "parked") {
				parkedPeers.delete(lifecycle.extensionId);
				parkedPeers.set(lifecycle.extensionId, lifecycle.surfaceId);
				// Issue #970: enforce on received park announcements too, not
				// only in park(). Surfaces parking in a burst each enforce on
				// a partial view, so without this the registry can settle
				// over cap with nobody left to evict.
				enforceParkedCap();
				return;
			}
			if (lifecycle.event === "ready" || lifecycle.event === "closing") {
				parkedPeers.delete(lifecycle.extensionId);
				return;
			}
			if (
				lifecycle.event === "evict" &&
				lifecycle.extensionId === extensionId &&
				parked
			) {
				evictParkedSurface();
			}
			return;
		}
		if (
			envelope.channel !== SHELL_CHANNELS.surfaceOpen ||
			envelope.kind !== "publish" ||
			!isSurfaceOpenPayload(envelope.payload)
		) {
			return;
		}
		const payload = envelope.payload;
		if (payload.extensionId !== extensionId) {
			return;
		}
		const target =
			typeof envelope.targetSurfaceId === "string"
				? envelope.targetSurfaceId.trim()
				: "";
		if (target && target !== extensionId) {
			return;
		}
		// Issue #968: generation ordering. A publish at or below the last
		// applied generation is a stale redelivery — ignore it on both
		// parked and visible surfaces so it cannot roll back newer state.
		const seq =
			typeof payload.openSeq === "number" ? payload.openSeq : undefined;
		if (seq !== undefined && seq <= lastOpenSeq) {
			return;
		}
		if (parked) {
			applyOpen(payload.params, seq);
			return;
		}
		// The surface is already visible. A strictly newer generation that
		// lands inside the supersede window still wins — this is the
		// residual #961 race where the deferred focus fallback opened the
		// surface with the previous open's params before this publish
		// arrived. Outside the window visible surfaces stay refocus-only.
		if (
			seq !== undefined &&
			Date.now() - lastOpenAt <= OPEN_SUPERSEDE_WINDOW_MS
		) {
			applyOpen(payload.params, seq);
		}
	};
	const unsubBus = transport.subscribe(onMessage);

	const onFocus = (): void => {
		// Issue #961: `currentParams()` still holds the PREVIOUS open's
		// params for a parked surface, and window focus races the
		// surfaceOpen publish that carries this open's params. Firing
		// immediately lets the stale snapshot win: the surface remounts
		// with the old presetToolSurfaceId and the real publish arrives
		// after `parked` already cleared, so it is ignored. Defer the
		// focus fallback so an in-flight publish wins; triggerOpen still
		// no-ops once parked clears, covering the publish-missed case
		// exactly as before.
		if (typeof globalThis.setTimeout === "function") {
			globalThis.setTimeout(
				() => triggerOpen(currentParams()),
				PARKED_FOCUS_OPEN_DELAY_MS,
			);
		}
	};
	win.addEventListener("focus", onFocus);

	return () => {
		unsubBus();
		win.removeEventListener("focus", onFocus);
		clearParkIdleTimer();
		if (win.close === wrappedClose) {
			win.close = originalClose;
		}
	};
};

/**
 * Subscribes to `surfaceLifecycle` ready announcements for one physical
 * Extension Id. Returns an unsubscribe function; callers must invoke it when
 * the wait ends (ready received or retry budget exhausted) so listeners do
 * not accumulate on long-lived panel surfaces.
 */
export const subscribeSurfaceReady = (
	win: Window,
	extensionId: string,
	onReady: () => void,
): (() => void) => {
	const target = extensionId.trim();
	if (!target) {
		return () => {};
	}
	const transport = createSurfaceLink(win);
	return transport.subscribe((envelope) => {
		if (
			envelope.channel !== SHELL_CHANNELS.surfaceLifecycle ||
			envelope.kind !== "publish" ||
			!isSurfaceReadyPayload(envelope.payload) ||
			envelope.payload.extensionId !== target
		) {
			return;
		}
		onReady();
	});
};

/**
 * Issue #904: after a surface announces `closing`, defer
 * `requestOpenExtension` for the same extensionId until the host has had
 * time to destroy the previous CEP browser process. Without the gap the
 * host can spawn the replacement while teardown is still in flight and
 * the two browser processes race inside libcef (ae-a8n#483 family,
 * libcef+0x582d3ad). Surfaces killed without pagehide (host-initiated
 * teardown) simply never populate the registry — opens behave as before.
 * Issue #950: the crash trigger was later proven to be the dying
 * engine's own teardown (window message dispatch during destroy), so a
 * longer reopen-side settle cannot prevent it — devnode A/B showed
 * 8s settle still produced ~10 crashes / ~25 destroys. Reverted to the
 * original 2s to restore reopen latency.
 */
const CLOSING_SETTLE_MS = 2000;
const closingSettlements = new WeakMap<Window, Map<string, number>>();
const closingSubscriptions = new WeakMap<Window, () => void>();
/** extensionId -> pending deferred open timer (one per opener window). */
const deferredOpenCalls = new WeakMap<
	Window,
	Map<string, ReturnType<typeof setTimeout>>
>();

const closingSettlementFor = (win: Window, extensionId: string): number => {
	const settlements = closingSettlements.get(win);
	const until = settlements?.get(extensionId) ?? 0;
	return until > Date.now() ? until - Date.now() : 0;
};

/**
 * Issue #918 follow-up (#920): extensionIds of keep-alive surfaces that
 * announced `parked` and have not since come back (`ready`) or died
 * (`closing`). Openers consult this to prefer reusing a parked surface
 * over spawning a new CEP browser process.
 */
const parkedSurfaceIds = new WeakMap<Window, Set<string>>();

const ensureClosingSubscription = (win: Window): void => {
	if (closingSubscriptions.has(win)) {
		return;
	}
	const settlements = new Map<string, number>();
	closingSettlements.set(win, settlements);
	const parked = new Set<string>();
	parkedSurfaceIds.set(win, parked);
	const transport = createSurfaceLink(win);
	const unsub = transport.subscribe((envelope) => {
		if (
			envelope.channel !== SHELL_CHANNELS.surfaceLifecycle ||
			envelope.kind !== "publish" ||
			!isSurfaceLifecyclePayload(envelope.payload)
		) {
			return;
		}
		const payload = envelope.payload;
		const extensionId = payload.extensionId.trim();
		if (!extensionId) {
			return;
		}
		if (payload.event === "closing") {
			settlements.set(extensionId, Date.now() + CLOSING_SETTLE_MS);
			parked.delete(extensionId);
			return;
		}
		if (payload.event === "parked") {
			parked.add(extensionId);
			settlements.delete(extensionId);
			return;
		}
		if (payload.event === "ready") {
			parked.delete(extensionId);
		}
	});
	closingSubscriptions.set(win, unsub);
};

/**
 * Issue #920: claims one parked keep-alive surface for reuse, preferring
 * `candidates` order. The id is removed from the parked set immediately —
 * the surface is being reopened, not parked — so a second allocation in
 * the same tick cannot double-book it while the `ready` announcement is
 * still in flight. Returns null when no candidate is parked.
 */
export const claimParkedSurfaceExtensionId = (
	win: Window,
	candidates: readonly string[],
): string | null => {
	ensureClosingSubscription(win);
	const parked = parkedSurfaceIds.get(win);
	if (!parked || parked.size === 0) {
		return null;
	}
	for (const id of candidates) {
		const trimmed = id.trim();
		if (trimmed && parked.has(trimmed)) {
			parked.delete(trimmed);
			return trimmed;
		}
	}
	return null;
};

/**
 * Issue #892: extensionId -> epoch ms until which a resend burst is
 * considered in flight. Stacking a second burst while the host is still
 * processing the first lets CEP spawn parallel CEPHtmlEngine browser
 * processes for one surface; on Windows the loser faults inside libcef
 * (CrBrowserMain null deref, ae-a8n#483 family) and the survivor can wedge
 * with the debug port bound but no live page. Entries clear on `ready`
 * (spawn finished) or expire with the burst schedule.
 */
const inFlightOpenBursts = new WeakMap<Window, Map<string, number>>();
const OPEN_BURST_WINDOW_MS = 7500;

const openDialogSurface = (
	win: Window,
	input: {
		extensionId: string;
		params: Record<string, unknown>;
	},
) => {
	const keys = Object.keys(input.params);
	const payload = keys.length === 0 ? "" : JSON.stringify(input.params);
	const csFactory = getCsFactory(win);
	ensureClosingSubscription(win);
	const settleKey = input.extensionId.trim();
	// Issue #918: deliver params to a parked keep-alive surface for this
	// extensionId. Fresh spawns miss the publish (they boot with
	// getArguments) and visible surfaces ignore it — both correct.
	publishModelessOpenParams(win, {
		extensionId: input.extensionId,
		params: input.params,
	});

	const callOpen = (): void => {
		// Issue #904: while a `closing` announcement for this extension is
		// still settling, collapse every open attempt into a single deferred
		// fire at the settle boundary so the host finishes teardown before
		// the replacement browser process spawns.
		const delay = closingSettlementFor(win, settleKey);
		if (delay > 0 && typeof globalThis.setTimeout === "function") {
			let pendingDeferred = deferredOpenCalls.get(win);
			if (!pendingDeferred) {
				pendingDeferred = new Map();
				deferredOpenCalls.set(win, pendingDeferred);
			}
			if (!pendingDeferred.has(settleKey)) {
				const id = globalThis.setTimeout(() => {
					pendingDeferred?.delete(settleKey);
					callOpen();
				}, delay);
				pendingDeferred.set(settleKey, id);
			}
			return;
		}
		if (csFactory) {
			const cs = new csFactory();
			cs.requestOpenExtension?.(input.extensionId, payload);
			return;
		}
		getAdobeHost(win)?.requestOpenExtension?.(input.extensionId, payload);
	};

	// CEF / AE: First call may only initialize the subprocess with no UI.
	// Resend same payload incrementally to cover until host brings Modeless to front.
	// Issue #893: stop resending once the target surface announces ready —
	// every extra requestOpenExtension widens the respawn race window that
	// crashes CEPHtmlEngine's browser process (ae-a8n#483 family) and costs
	// host IPC. The full schedule still runs when no ready arrives (surface
	// already live, spawn failed, or non-CEP host), matching prior behaviour.
	let ready = false;
	const pending = new Set<ReturnType<typeof setTimeout>>();
	let bursts = inFlightOpenBursts.get(win);
	if (!bursts) {
		bursts = new Map();
		inFlightOpenBursts.set(win, bursts);
	}
	let unsubReady: (() => void) | null = subscribeSurfaceReady(
		win,
		input.extensionId,
		() => {
			ready = true;
			bursts?.delete(input.extensionId);
			for (const id of pending) {
				clearTimeout(id);
			}
			pending.clear();
			unsubReady?.();
			unsubReady = null;
		},
	);
	// Bound the listener lifetime even when no ready ever arrives.
	if (typeof globalThis.setTimeout === "function") {
		globalThis.setTimeout(() => {
			unsubReady?.();
			unsubReady = null;
		}, 8000);
	}

	const burstUntil = bursts.get(input.extensionId) ?? 0;
	if (burstUntil > Date.now()) {
		// Issue #892: a burst for this extension is already in flight — its own
		// resend schedule still covers the open. Keep the immediate calls so a
		// genuinely dropped first attempt still gets one cheap retry; during a
		// close-settle window callOpen defers them past teardown itself.
		callOpen();
		if (typeof queueMicrotask === "function") {
			queueMicrotask(callOpen);
		}
		return;
	}
	// Issue #904: when the previous surface for this extension announced
	// `closing`, hold the whole burst until the settle boundary so the host
	// finishes destroying the old browser process before the replacement
	// spawn race can start. The burst window covers the deferred start.
	const settleDelay = closingSettlementFor(win, settleKey);
	bursts.set(
		input.extensionId,
		Date.now() + settleDelay + OPEN_BURST_WINDOW_MS,
	);

	const beginBurst = (): void => {
		callOpen();
		if (typeof queueMicrotask === "function") {
			queueMicrotask(callOpen);
		}
		if (typeof globalThis.setTimeout === "function") {
			const followMs = [16, 48, 112, 220, 400, 700, 1100, 1800, 2600] as const;
			for (const ms of followMs) {
				const id = globalThis.setTimeout(() => {
					pending.delete(id);
					if (!ready) {
						callOpen();
					}
				}, ms);
				pending.add(id);
			}
		}
	};

	if (settleDelay > 0 && typeof globalThis.setTimeout === "function") {
		globalThis.setTimeout(beginBurst, settleDelay);
	} else {
		beginBurst();
	}
};

export { openDialogSurface as openCepDialogSurface };

const readOpenParams = <T extends Record<string, unknown>>(
	win: Window,
): T | null => {
	// Issue #918: a keep-alive surface re-opened via the surfaceOpen bus
	// carries its params out-of-band; prefer them over getArguments(),
	// which still holds the params the surface originally booted with.
	const override = openParamsOverrides.get(win);
	if (override) {
		return override as T;
	}
	const adobe = getAdobeHost(win);
	const fromAdobe = (() => {
		try {
			return adobe?.getArguments?.() ?? null;
		} catch {
			return null;
		}
	})();

	const csFactory = getCsFactory(win);
	const fromCs = (() => {
		if (!csFactory) {
			return null;
		}
		try {
			const cs = new csFactory();
			return cs.getArguments?.() ?? null;
		} catch {
			return null;
		}
	})();

	const raw = fromAdobe ?? fromCs ?? null;
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === "object" && !Array.isArray(raw)) {
		return raw as T;
	}
	if (typeof raw !== "string" || raw.length === 0) {
		return null;
	}

	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
};

export { readOpenParams as readCepOpenParams };

/** CEP extension id for ty-plus workspace surfaces (panel-1 is the docked primary). */
export const tyPlusWorkspaceExtensionId = (panelIndex: number): string =>
	tyPlusExtensionId(`panel${panelIndex}`);
