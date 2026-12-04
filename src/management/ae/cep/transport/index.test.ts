// @vitest-environment happy-dom

/**
 * Regression tests for Issue #129: the cross-surface debug log
 * envelope channel must be a member of `SHELL_CHANNELS`, otherwise the
 * `isSurfaceMessageEnvelope` validator silently drops every message at
 * the receiving side. We exercise the validator directly so this
 * invariant does not regress.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	__resetTransportSubscriberDiagnosticsForTest,
	announceSurfaceClosing,
	announceSurfaceReady,
	claimParkedSurfaceExtensionId,
	createCepSurfaceTransport,
	installModelessKeepAlive,
	installSurfaceClosingAnnounce,
	isSurfaceMessageEnvelope,
	openCepDialogSurface,
	readCepOpenParams,
	scheduleSurfaceReadyAnnounces,
	subscribeSurfaceReady,
} from "@/management/ae/cep/transport/index";
import { _resetBusForTests, getEntries } from "@/management/debug/logger";
import {
	SHELL_CHANNELS,
	type SurfaceMessageEnvelope,
} from "@/management/workspace/surface/contract";

const baseEnvelope = (
	overrides: Partial<SurfaceMessageEnvelope> = {},
): SurfaceMessageEnvelope => ({
	messageId: "msg-1",
	channel: SHELL_CHANNELS.debug,
	kind: "publish",
	sourceSurfaceId: "panel-1",
	createdAt: Date.now(),
	payload: {},
	...overrides,
});

describe("isSurfaceMessageEnvelope — channel set", () => {
	it.each(Object.values(SHELL_CHANNELS))("accepts %s", (channel) => {
		expect(isSurfaceMessageEnvelope(baseEnvelope({ channel }))).toBe(true);
	});

	it("rejects an unknown channel string", () => {
		expect(
			isSurfaceMessageEnvelope(
				baseEnvelope({ channel: "com.example.somethingelse" }),
			),
		).toBe(false);
	});

	it("rejects an empty channel string", () => {
		expect(isSurfaceMessageEnvelope(baseEnvelope({ channel: "" }))).toBe(false);
	});

	it("rejects a non-string channel", () => {
		expect(
			isSurfaceMessageEnvelope(
				baseEnvelope({ channel: 42 as unknown as string }),
			),
		).toBe(false);
	});

	it("rejects non-object / null / array inputs", () => {
		expect(isSurfaceMessageEnvelope(null)).toBe(false);
		expect(isSurfaceMessageEnvelope(undefined)).toBe(false);
		expect(isSurfaceMessageEnvelope("hello")).toBe(false);
		expect(isSurfaceMessageEnvelope([])).toBe(false);
	});

	it("rejects an envelope with an invalid sourceSurfaceId", () => {
		expect(
			isSurfaceMessageEnvelope(baseEnvelope({ sourceSurfaceId: "attacker" })),
		).toBe(false);
	});

	it.each(["request", "response", "publish"] as const)(
		"accepts kind=%s",
		(kind) => {
			expect(isSurfaceMessageEnvelope(baseEnvelope({ kind }))).toBe(true);
		},
	);

	it("rejects an unknown kind", () => {
		expect(
			isSurfaceMessageEnvelope(
				baseEnvelope({ kind: "broadcast" as unknown as "publish" }),
			),
		).toBe(false);
	});

	it("rejects non-positive createdAt", () => {
		expect(isSurfaceMessageEnvelope(baseEnvelope({ createdAt: 0 }))).toBe(
			false,
		);
		expect(isSurfaceMessageEnvelope(baseEnvelope({ createdAt: -1 }))).toBe(
			false,
		);
	});

	it("rejects a non-string messageId", () => {
		expect(
			isSurfaceMessageEnvelope(
				baseEnvelope({ messageId: 1 as unknown as string }),
			),
		).toBe(false);
	});

	it("rejects an empty messageId", () => {
		expect(isSurfaceMessageEnvelope(baseEnvelope({ messageId: "" }))).toBe(
			false,
		);
	});
});

describe("createCepSurfaceTransport — publish dispatch (Issue #67)", () => {
	it("sends the sender's own extensionId on every dispatched scope", async () => {
		const dispatched: Array<Record<string, unknown>> = [];
		const win = {
			CSInterface: class {
				getApplicationID() {
					return "AEFT";
				}
				getExtensionID() {
					return "app.ty-plus.panel1";
				}
				dispatchEvent(event: Record<string, unknown>) {
					dispatched.push(event);
				}
			},
			CSEvent: class {
				type: string;
				scope: string;
				appId: string | null;
				extensionId: string | null;
				data = "";
				constructor(
					type: string,
					scope: string,
					appId?: string | null,
					extensionId?: string | null,
				) {
					this.type = type;
					this.scope = scope;
					this.appId = appId ?? null;
					this.extensionId = extensionId ?? null;
				}
			},
		} as unknown as Window;

		const transport = createCepSurfaceTransport(win);
		await transport.publish(baseEnvelope());

		// APPLICATION + GLOBAL scopes, one event each.
		expect(dispatched).toHaveLength(2);
		for (const event of dispatched) {
			expect(event.extensionId).toBe("app.ty-plus.panel1");
			expect(event.extensionId).not.toBe("");
		}
	});

	it("still publishes when CSEvent factory is absent", async () => {
		const dispatched: Array<Record<string, unknown>> = [];
		const win = {
			CSInterface: class {
				getApplicationID() {
					return "AEFT";
				}
				getExtensionID() {
					return "app.ty-plus.panel2";
				}
				dispatchEvent(event: Record<string, unknown>) {
					dispatched.push(event);
				}
			},
		} as unknown as Window;

		const transport = createCepSurfaceTransport(win);
		await transport.publish(baseEnvelope());

		expect(dispatched).toHaveLength(2);
		for (const event of dispatched) {
			expect(event.extensionId).toBe("app.ty-plus.panel2");
		}
	});
});

describe("createCepSurfaceTransport — subscribe (issue 139)", () => {
	const createListeningWindow = () => {
		const listeners = new Map<string, (ev: { data: string }) => void>();
		const win = {
			__adobe_cep__: {
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					listeners.set(type, handler);
				},
				removeEventListener: () => {},
				dispatchEvent: () => {},
			},
		} as unknown as Window;
		return { win, listeners };
	};

	it("ignores payloads that are not valid JSON", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		const seen: SurfaceMessageEnvelope[] = [];
		transport.subscribe((msg) => seen.push(msg));

		listeners.get("com.typlus.surfaceMessage")?.({ data: "{not json" });
		expect(seen).toHaveLength(0);
	});

	it("ignores payloads that fail envelope validation", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		const seen: SurfaceMessageEnvelope[] = [];
		transport.subscribe((msg) => seen.push(msg));

		listeners.get("com.typlus.surfaceMessage")?.({
			data: JSON.stringify({ hello: "world" }),
		});
		expect(seen).toHaveLength(0);
	});

	it("delivers valid envelopes to the handler", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		const seen: SurfaceMessageEnvelope[] = [];
		transport.subscribe((msg) => seen.push(msg));

		const envelope = baseEnvelope();
		listeners.get("com.typlus.surfaceMessage")?.({
			data: JSON.stringify(envelope),
		});
		expect(seen).toEqual([envelope]);
	});

	it("propagates handler errors instead of swallowing them", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		transport.subscribe(() => {
			throw new Error("placement merge failed");
		});

		const envelope = baseEnvelope();
		expect(() =>
			listeners.get("com.typlus.surfaceMessage")?.({
				data: JSON.stringify(envelope),
			}),
		).toThrow("placement merge failed");
	});
});

describe("createCepSurfaceTransport — subscriber failure diagnostics (Issue #71)", () => {
	const createListeningWindow = () => {
		const listeners = new Map<string, (ev: { data: string }) => void>();
		const win = {
			__adobe_cep__: {
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					listeners.set(type, handler);
				},
				removeEventListener: () => {},
				dispatchEvent: () => {},
			},
		} as unknown as Window;
		return { win, listeners };
	};

	const fire = (
		listeners: Map<string, (ev: { data: string }) => void>,
		overrides: Partial<SurfaceMessageEnvelope> = {},
	) =>
		listeners.get("com.typlus.surfaceMessage")?.({
			data: JSON.stringify(baseEnvelope(overrides)),
		});

	beforeEach(() => {
		_resetBusForTests();
		__resetTransportSubscriberDiagnosticsForTest();
	});

	it("records a bounded diagnostic naming channel and thrown value, then rethrows", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		transport.subscribe(() => {
			throw new Error("placement merge failed");
		});

		expect(() => fire(listeners)).toThrow("placement merge failed");

		const entries = getEntries().filter(
			(e) => e.action === "transport:subscriber-error",
		);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.level).toBe("warn");
		expect(entries[0]?.source).toBe("workspace");
		expect(entries[0]?.context).toMatchObject({
			channel: SHELL_CHANNELS.debug,
			kind: "publish",
			sourceSurfaceId: "panel-1",
			messageId: "msg-1",
		});
		expect(String(entries[0]?.context?.thrown)).toContain(
			"placement merge failed",
		);
	});

	it("describes a thrown DOM Event by constructor name and type", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		transport.subscribe(() => {
			throw new Event("com.typlus.surfaceMessage");
		});

		expect(() => fire(listeners)).toThrow();

		const entries = getEntries().filter(
			(e) => e.action === "transport:subscriber-error",
		);
		expect(entries).toHaveLength(1);
		expect(entries[0]?.context?.thrown).toBe(
			"Event[com.typlus.surfaceMessage]",
		);
	});

	it("stops recording diagnostics after the per-load budget", () => {
		const { win, listeners } = createListeningWindow();
		const transport = createCepSurfaceTransport(win);
		transport.subscribe(() => {
			throw new Error("always fails");
		});

		for (let i = 0; i < 8; i += 1) {
			expect(() => fire(listeners)).toThrow("always fails");
		}

		const entries = getEntries().filter(
			(e) => e.action === "transport:subscriber-error",
		);
		expect(entries).toHaveLength(5);
	});
});

describe("surface lifecycle ready gating (Issue #893)", () => {
	const TARGET_EXT = "app.ty-plus.dev.dialog-settings";

	const createOpenWindow = () => {
		const listeners = new Map<string, Array<(ev: { data: string }) => void>>();
		const opens: string[] = [];
		const win = {
			__adobe_cep__: {
				requestOpenExtension: (extensionId: string) => {
					opens.push(extensionId);
				},
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type) ?? [];
					list.push(handler);
					listeners.set(type, list);
				},
				removeEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type);
					if (!list) return;
					const idx = list.indexOf(handler);
					if (idx >= 0) list.splice(idx, 1);
				},
				dispatchEvent: () => {},
			},
		} as unknown as Window;
		return { win, listeners, opens };
	};

	const fireEnvelope = (
		listeners: Map<string, Array<(ev: { data: string }) => void>>,
		overrides: Partial<SurfaceMessageEnvelope> = {},
	) => {
		const ev = { data: JSON.stringify(baseEnvelope(overrides)) };
		for (const handler of listeners.get("com.typlus.surfaceMessage") ?? []) {
			handler(ev);
		}
	};

	type ListenerMap = Map<string, Array<(ev: { data: string }) => void>>;

	const fireReady = (
		listeners: ListenerMap,
		extensionId: string,
		surfaceId = "dialog-settings",
	) =>
		fireEnvelope(listeners, {
			channel: SHELL_CHANNELS.surfaceLifecycle,
			sourceSurfaceId: surfaceId,
			payload: { event: "ready", extensionId, surfaceId },
		});

	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("stops resending requestOpenExtension once the surface announces ready", async () => {
		const { win, listeners, opens } = createOpenWindow();
		openCepDialogSurface(win, {
			extensionId: TARGET_EXT,
			params: { openerSurfaceId: "panel-1" },
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(opens).toHaveLength(2); // immediate + microtask

		await vi.advanceTimersByTimeAsync(300);
		const before = opens.length;
		expect(before).toBeGreaterThan(2);

		fireReady(listeners, TARGET_EXT);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(opens).toHaveLength(before);
	});

	it("keeps the full retry schedule when no ready arrives", async () => {
		const { win, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(10_000);
		// immediate + microtask + 9 scheduled retries
		expect(opens).toHaveLength(11);
	});

	it("ignores ready announcements for a different extensionId", async () => {
		const { win, listeners, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);

		fireReady(listeners, "app.ty-plus.dev.dialog-presets");
		await vi.advanceTimersByTimeAsync(10_000);
		expect(opens).toHaveLength(11);
	});

	it("coalesces overlapping open bursts for the same extensionId", async () => {
		const { win, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		// First burst: immediate + microtask. Second (coalesced): same two
		// immediate calls only — no second resend schedule.
		expect(opens).toHaveLength(4);

		await vi.advanceTimersByTimeAsync(10_000);
		// 11 from the first burst + 2 immediate from the coalesced call.
		expect(opens).toHaveLength(13);
	});

	it("allows a fresh burst after the in-flight window expires", async () => {
		const { win, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);

		await vi.advanceTimersByTimeAsync(8_000);
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(10_000);
		// First burst ran its full 11; the second open started a new burst.
		expect(opens.length).toBeGreaterThanOrEqual(22);
	});

	it("announceSurfaceReady publishes a lifecycle ready envelope on both scopes", () => {
		const dispatched: string[] = [];
		const win = {
			__adobe_cep__: {
				dispatchEvent: (event: { data: string }) => {
					dispatched.push(event.data);
				},
			},
		} as unknown as Window;

		announceSurfaceReady(win, {
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});

		expect(dispatched).toHaveLength(2); // APPLICATION + GLOBAL
		const envelope = JSON.parse(
			dispatched[0] ?? "{}",
		) as SurfaceMessageEnvelope;
		expect(envelope.channel).toBe(SHELL_CHANNELS.surfaceLifecycle);
		expect(envelope.kind).toBe("publish");
		expect(envelope.sourceSurfaceId).toBe("dialog-settings");
		expect(envelope.payload).toMatchObject({
			event: "ready",
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});
		expect(isSurfaceMessageEnvelope(envelope)).toBe(true);
	});

	it("announceSurfaceReady is a no-op for empty ids", () => {
		const dispatched: string[] = [];
		const win = {
			__adobe_cep__: {
				dispatchEvent: (event: { data: string }) => {
					dispatched.push(event.data);
				},
			},
		} as unknown as Window;

		announceSurfaceReady(win, {
			extensionId: "",
			surfaceId: "dialog-settings",
		});
		announceSurfaceReady(win, { extensionId: TARGET_EXT, surfaceId: "" });
		expect(dispatched).toHaveLength(0);
	});

	it("subscribeSurfaceReady fires only for the matching extensionId", () => {
		const { win, listeners } = createOpenWindow();
		let calls = 0;
		const unsub = subscribeSurfaceReady(win, TARGET_EXT, () => {
			calls += 1;
		});

		fireReady(listeners, "app.typlus.dev.dialog-presets");
		expect(calls).toBe(0);

		fireReady(listeners, TARGET_EXT);
		expect(calls).toBe(1);

		unsub();
		fireReady(listeners, TARGET_EXT);
		expect(calls).toBe(1);
	});
});

describe("surface lifecycle closing settle gate (Issue #904)", () => {
	const TARGET_EXT = "app.ty-plus.dev.dialog-settings";

	const createOpenWindow = () => {
		const listeners = new Map<string, Array<(ev: { data: string }) => void>>();
		const opens: string[] = [];
		const win = {
			__adobe_cep__: {
				requestOpenExtension: (extensionId: string) => {
					opens.push(extensionId);
				},
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type) ?? [];
					list.push(handler);
					listeners.set(type, list);
				},
				removeEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type);
					if (!list) return;
					const idx = list.indexOf(handler);
					if (idx >= 0) list.splice(idx, 1);
				},
				dispatchEvent: () => {},
			},
		} as unknown as Window;
		return { win, listeners, opens };
	};

	type ListenerMap = Map<string, Array<(ev: { data: string }) => void>>;

	const fireEnvelope = (
		listeners: ListenerMap,
		overrides: Partial<SurfaceMessageEnvelope> = {},
	) => {
		const ev = { data: JSON.stringify(baseEnvelope(overrides)) };
		for (const handler of listeners.get("com.typlus.surfaceMessage") ?? []) {
			handler(ev);
		}
	};

	const fireClosing = (
		listeners: ListenerMap,
		extensionId: string,
		surfaceId = "dialog-settings",
	) =>
		fireEnvelope(listeners, {
			channel: SHELL_CHANNELS.surfaceLifecycle,
			sourceSurfaceId: surfaceId,
			payload: { event: "closing", extensionId, surfaceId },
		});

	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("defers requestOpenExtension until the close-settle boundary", async () => {
		const { win, listeners, opens } = createOpenWindow();
		// Prime the closing subscription via an initial open, then simulate
		// the surface announcing teardown.
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		expect(opens.length).toBeGreaterThan(0);

		fireClosing(listeners, TARGET_EXT);
		const before = opens.length;

		// A reopen inside the settle window must not touch the host yet.
		await vi.advanceTimersByTimeAsync(1_000);
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		expect(opens).toHaveLength(before);

		// After the settle boundary the deferred burst fires.
		await vi.advanceTimersByTimeAsync(7_500);
		expect(opens.length).toBeGreaterThan(before);
	});

	it("collapses overlapping opens during settle into the deferred burst", async () => {
		const { win, listeners, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		fireClosing(listeners, TARGET_EXT);
		const before = opens.length;

		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(9_000);
		// Deferred burst ran once; no runaway duplication beyond the normal
		// burst schedule of a single open.
		expect(opens.length).toBeLessThanOrEqual(before + 15);
		expect(opens.length).toBeGreaterThan(before);
	});

	it("does not defer opens for a different extensionId", async () => {
		const { win, listeners, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		fireClosing(listeners, "app.ty-plus.dev.dialog-presets");
		const before = opens.length;

		openCepDialogSurface(win, {
			extensionId: "app.ty-plus.dev.dialog-messages",
			params: {},
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(opens.length).toBe(before + 2);
	});

	it("opens normally once the settle window has expired", async () => {
		const { win, listeners, opens } = createOpenWindow();
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		fireClosing(listeners, TARGET_EXT);

		await vi.advanceTimersByTimeAsync(9_000);
		const before = opens.length;
		openCepDialogSurface(win, { extensionId: TARGET_EXT, params: {} });
		await vi.advanceTimersByTimeAsync(0);
		expect(opens.length).toBe(before + 2);
	});

	it("announceSurfaceClosing publishes a lifecycle closing envelope", () => {
		const dispatched: string[] = [];
		const win = {
			__adobe_cep__: {
				dispatchEvent: (event: { data: string }) => {
					dispatched.push(event.data);
				},
			},
		} as unknown as Window;

		announceSurfaceClosing(win, {
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});

		expect(dispatched).toHaveLength(2);
		const envelope = JSON.parse(
			dispatched[0] ?? "{}",
		) as SurfaceMessageEnvelope;
		expect(envelope.channel).toBe(SHELL_CHANNELS.surfaceLifecycle);
		expect(envelope.payload).toMatchObject({
			event: "closing",
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});
		expect(isSurfaceMessageEnvelope(envelope)).toBe(true);
	});
});

describe("lifecycle announce delivery timing (CEP drops boot/unload dispatches)", () => {
	const TARGET_EXT = "app.ty-plus.dev.dialog-settings";

	const createSurfaceWindow = (readyState: DocumentReadyState = "complete") => {
		const dispatched: string[] = [];
		const listeners = new Map<string, Array<() => void>>();
		const closeMock = vi.fn();
		const win = {
			document: { readyState },
			close: closeMock,
			addEventListener: (type: string, fn: () => void) => {
				const list = listeners.get(type) ?? [];
				list.push(fn);
				listeners.set(type, list);
			},
			removeEventListener: (type: string, fn: () => void) => {
				const list = listeners.get(type);
				if (!list) return;
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			__adobe_cep__: {
				dispatchEvent: (event: { data: string }) => {
					dispatched.push(event.data);
				},
			},
		} as unknown as Window;
		const fire = (type: string) => {
			for (const fn of listeners.get(type) ?? []) fn();
		};
		const payloads = () =>
			dispatched.map(
				(d) =>
					(JSON.parse(d) as SurfaceMessageEnvelope).payload as {
						event?: string;
						surfaceId?: string;
					},
			);
		return { win, dispatched, fire, payloads, closeMock };
	};

	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("scheduleSurfaceReadyAnnounces waits for load then retries on a bounded schedule", () => {
		const { win, fire, payloads } = createSurfaceWindow("loading");
		scheduleSurfaceReadyAnnounces(win, {
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});
		expect(payloads()).toHaveLength(0);

		fire("load");
		expect(payloads().filter((p) => p.event === "ready")).toHaveLength(2);

		vi.advanceTimersByTime(300);
		expect(payloads().filter((p) => p.event === "ready")).toHaveLength(4);

		vi.advanceTimersByTime(10_000);
		// initial + 4 retries, each dispatched on APPLICATION + GLOBAL
		expect(payloads().filter((p) => p.event === "ready")).toHaveLength(10);
	});

	it("scheduleSurfaceReadyAnnounces fires immediately when already complete", () => {
		const { win, payloads } = createSurfaceWindow("complete");
		scheduleSurfaceReadyAnnounces(win, {
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		});
		expect(payloads().filter((p) => p.event === "ready")).toHaveLength(2);
	});

	it("installSurfaceClosingAnnounce announces on window.close before teardown", () => {
		const { win, payloads, closeMock } = createSurfaceWindow();
		installSurfaceClosingAnnounce(win, () => ({
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		}));
		(win as unknown as { close: () => void }).close();
		expect(closeMock).toHaveBeenCalledTimes(1);
		expect(payloads().filter((p) => p.event === "closing")).toHaveLength(2);
	});

	it("installSurfaceClosingAnnounce dedupes beforeunload/pagehide/close repeats", () => {
		const { win, fire, payloads, closeMock } = createSurfaceWindow();
		installSurfaceClosingAnnounce(win, () => ({
			extensionId: TARGET_EXT,
			surfaceId: "dialog-settings",
		}));
		fire("beforeunload");
		fire("pagehide");
		(win as unknown as { close: () => void }).close();
		// All three paths collapse into a single publish (two scopes).
		expect(closeMock).toHaveBeenCalledTimes(1);
		expect(payloads().filter((p) => p.event === "closing")).toHaveLength(2);
	});

	it("installSurfaceClosingAnnounce resolves ids lazily at fire time", () => {
		const { win, fire, payloads } = createSurfaceWindow();
		let surfaceId = "dialog-preset-tool-boot";
		installSurfaceClosingAnnounce(win, () => ({
			extensionId: TARGET_EXT,
			surfaceId,
		}));
		surfaceId = "dialog-preset-add-1";
		fire("beforeunload");
		expect(
			payloads()
				.filter((p) => p.event === "closing")
				.every((p) => p.surfaceId === "dialog-preset-add-1"),
		).toBe(true);
	});
});

describe("modeless keep-alive surfaces (Issue #918)", () => {
	const TARGET_EXT = "app.ty-plus.dev.dialog-settings";

	const createKeepAliveWindow = () => {
		const listeners = new Map<string, Array<(ev: { data: string }) => void>>();
		const windowListeners = new Map<string, Array<() => void>>();
		const dispatched: string[] = [];
		const style: { visibility: string } = { visibility: "" };
		const closeMock = vi.fn();
		let beforeUnloadResult = true;
		const win = {
			document: {
				readyState: "complete",
				documentElement: { style },
			},
			close: closeMock,
			dispatchEvent: () => beforeUnloadResult,
			addEventListener: (type: string, fn: () => void) => {
				const list = windowListeners.get(type) ?? [];
				list.push(fn);
				windowListeners.set(type, list);
			},
			removeEventListener: (type: string, fn: () => void) => {
				const list = windowListeners.get(type);
				if (!list) return;
				const idx = list.indexOf(fn);
				if (idx >= 0) list.splice(idx, 1);
			},
			__adobe_cep__: {
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type) ?? [];
					list.push(handler);
					listeners.set(type, list);
				},
				removeEventListener: () => {},
				dispatchEvent: (event: { data: string }) => {
					dispatched.push(event.data);
				},
			},
		} as unknown as Window;
		const fireWindow = (type: string) => {
			for (const fn of windowListeners.get(type) ?? []) fn();
		};
		const fireEnvelope = (overrides: Partial<SurfaceMessageEnvelope> = {}) => {
			const ev = { data: JSON.stringify(baseEnvelope(overrides)) };
			for (const handler of listeners.get("com.typlus.surfaceMessage") ?? []) {
				handler(ev);
			}
		};
		const openPayloads = () =>
			dispatched
				.map((d) => JSON.parse(d) as SurfaceMessageEnvelope)
				.filter((e) => e.channel === SHELL_CHANNELS.surfaceOpen);
		const lifecycleEvents = () =>
			dispatched
				.map(
					(d) =>
						(JSON.parse(d) as SurfaceMessageEnvelope).payload as {
							event?: string;
						},
				)
				.filter((p) => p.event === "parked" || p.event === "ready");
		const allPayloads = () =>
			dispatched.map(
				(d) =>
					(JSON.parse(d) as SurfaceMessageEnvelope).payload as {
						event?: string;
						extensionId?: string;
						surfaceId?: string;
					},
			);
		return {
			win,
			style,
			closeMock,
			fireWindow,
			fireEnvelope,
			openPayloads,
			lifecycleEvents,
			allPayloads,
			setBeforeUnloadResult: (v: boolean) => {
				beforeUnloadResult = v;
			},
		};
	};

	const install = (
		win: Window,
		onOpen: (params: Record<string, unknown>) => void = () => {},
	) =>
		installModelessKeepAlive(win, {
			extensionId: TARGET_EXT,
			resolveSurfaceId: () => "dialog-settings",
			onOpen,
		});

	it("window.close() parks the surface instead of tearing down", () => {
		const { win, style, closeMock, lifecycleEvents } = createKeepAliveWindow();
		install(win);
		(win as unknown as { close: () => void }).close();
		expect(closeMock).not.toHaveBeenCalled();
		expect(style.visibility).toBe("hidden");
		expect(lifecycleEvents().filter((p) => p.event === "parked")).toHaveLength(
			2,
		);
	});

	it("honours a beforeunload veto instead of parking", () => {
		const { win, style, setBeforeUnloadResult } = createKeepAliveWindow();
		install(win);
		setBeforeUnloadResult(false);
		(win as unknown as { close: () => void }).close();
		expect(style.visibility).toBe("");
	});

	it("applies surfaceOpen params and restores visibility on a parked surface", async () => {
		const { win, style, fireEnvelope, fireWindow } = createKeepAliveWindow();
		const onOpen = vi.fn();
		install(win, onOpen);
		(win as unknown as { close: () => void }).close();
		expect(style.visibility).toBe("hidden");

		const params = { openerSurfaceId: "panel-3", marker: "reopen" };
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: { extensionId: TARGET_EXT, params },
		});
		expect(onOpen).toHaveBeenCalledWith(params);
		expect(style.visibility).toBe("");
		expect(readCepOpenParams(win)).toEqual(params);

		// A second identical open while visible is a no-op.
		onOpen.mockClear();
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: { extensionId: TARGET_EXT, params },
		});
		expect(onOpen).not.toHaveBeenCalled();

		// Focus while parked also re-opens with the latest known params,
		// after the deferred fallback delay (Issue #961).
		(win as unknown as { close: () => void }).close();
		expect(style.visibility).toBe("hidden");
		fireWindow("focus");
		expect(onOpen).not.toHaveBeenCalled();
		await new Promise((r) => setTimeout(r, 500));
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(style.visibility).toBe("");
	});

	it("lets an in-flight surfaceOpen publish win over a stale-params focus reopen (Issue #961)", async () => {
		const { win, style, fireEnvelope, fireWindow } = createKeepAliveWindow();
		const onOpen = vi.fn();
		install(win, onOpen);
		(win as unknown as { close: () => void }).close();
		expect(style.visibility).toBe("hidden");

		// Focus fires while the open's surfaceOpen publish is still in
		// flight; the deferred fallback must not apply stale params.
		fireWindow("focus");

		const params = {
			openerSurfaceId: "panel-9",
			presetToolSurfaceId: "tool-layer-comp",
		};
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: { extensionId: TARGET_EXT, params },
		});
		expect(onOpen).toHaveBeenCalledWith(params);
		expect(style.visibility).toBe("");

		// Once the deferred focus timer fires, parked has already cleared
		// so triggerOpen no-ops: no second open with stale params.
		await new Promise((r) => setTimeout(r, 500));
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(readCepOpenParams(win)).toEqual(params);
	});

	it("lets a newer-generation publish supersede a stale focus-fallback open (Issue #968)", async () => {
		const { win, style, fireEnvelope, fireWindow } = createKeepAliveWindow();
		const onOpen = vi.fn();
		install(win, onOpen);
		(win as unknown as { close: () => void }).close();

		// First open applies generation 1000.
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: {
				extensionId: TARGET_EXT,
				params: { presetToolSurfaceId: "tool-animation" },
				openSeq: 1000,
			},
		});
		expect(onOpen).toHaveBeenLastCalledWith({
			presetToolSurfaceId: "tool-animation",
		});

		// Park again; focus fires while the next open's publish is still
		// in flight, so the deferred fallback remounts with the PREVIOUS
		// open's params (the residual #961 race).
		(win as unknown as { close: () => void }).close();
		fireWindow("focus");
		await new Promise((r) => setTimeout(r, 500));
		expect(onOpen).toHaveBeenLastCalledWith({
			presetToolSurfaceId: "tool-animation",
		});
		expect(style.visibility).toBe("");

		// The real publish for the new open arrives after the fallback
		// already cleared `parked`. Its newer generation must still win.
		const params = { presetToolSurfaceId: "tool-layer-comp" };
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: { extensionId: TARGET_EXT, params, openSeq: 2000 },
		});
		expect(onOpen).toHaveBeenLastCalledWith(params);
		expect(readCepOpenParams(win)).toEqual(params);
	});

	it("ignores a surfaceOpen publish at or below the last applied generation (Issue #968)", () => {
		const { win, style, fireEnvelope } = createKeepAliveWindow();
		const onOpen = vi.fn();
		install(win, onOpen);
		(win as unknown as { close: () => void }).close();

		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: {
				extensionId: TARGET_EXT,
				params: { v: "new" },
				openSeq: 2000,
			},
		});
		expect(onOpen).toHaveBeenCalledTimes(1);

		// Park again: an older-generation redelivery must not reopen with
		// stale params.
		(win as unknown as { close: () => void }).close();
		expect(style.visibility).toBe("hidden");
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: {
				extensionId: TARGET_EXT,
				params: { v: "old" },
				openSeq: 1000,
			},
		});
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(style.visibility).toBe("hidden");

		// A same-generation redelivery while visible is likewise ignored.
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: TARGET_EXT,
			payload: {
				extensionId: TARGET_EXT,
				params: { v: "dup" },
				openSeq: 2000,
			},
		});
		expect(onOpen).toHaveBeenCalledTimes(1);
	});

	it("ignores a newer-generation publish outside the supersede window (Issue #968)", () => {
		vi.useFakeTimers();
		try {
			const { win, fireEnvelope } = createKeepAliveWindow();
			const onOpen = vi.fn();
			install(win, onOpen);
			(win as unknown as { close: () => void }).close();

			fireEnvelope({
				channel: SHELL_CHANNELS.surfaceOpen,
				sourceSurfaceId: "panel-1",
				targetSurfaceId: TARGET_EXT,
				payload: {
					extensionId: TARGET_EXT,
					params: { v: 1 },
					openSeq: 1000,
				},
			});
			expect(onOpen).toHaveBeenCalledTimes(1);

			// Well past the supersede window a visible surface keeps the
			// pre-#918 refocus-only semantics.
			vi.advanceTimersByTime(60_000);
			fireEnvelope({
				channel: SHELL_CHANNELS.surfaceOpen,
				sourceSurfaceId: "panel-1",
				targetSurfaceId: TARGET_EXT,
				payload: {
					extensionId: TARGET_EXT,
					params: { v: 2 },
					openSeq: Date.now(),
				},
			});
			expect(onOpen).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it("ignores surfaceOpen messages for other extensionIds", () => {
		const { win, fireEnvelope } = createKeepAliveWindow();
		const onOpen = vi.fn();
		install(win, onOpen);
		(win as unknown as { close: () => void }).close();
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceOpen,
			sourceSurfaceId: "panel-1",
			targetSurfaceId: "app.ty-plus.dev.dialog-presets",
			payload: {
				extensionId: "app.ty-plus.dev.dialog-presets",
				params: {},
			},
		});
		expect(onOpen).not.toHaveBeenCalled();
	});

	it("openDialogSurface publishes open params on the surfaceOpen channel", () => {
		const { win, openPayloads } = createKeepAliveWindow();
		(
			win as unknown as {
				__adobe_cep__: { requestOpenExtension: () => void };
			}
		).__adobe_cep__.requestOpenExtension = () => {};
		openCepDialogSurface(win, {
			extensionId: TARGET_EXT,
			params: { openerSurfaceId: "panel-2", foo: 1 },
		});
		const opens = openPayloads();
		expect(opens.length).toBeGreaterThan(0);
		for (const envelope of opens) {
			expect(envelope.targetSurfaceId).toBe(TARGET_EXT);
			expect(envelope.payload).toEqual({
				extensionId: TARGET_EXT,
				params: { openerSurfaceId: "panel-2", foo: 1 },
				openSeq: expect.any(Number),
			});
		}
	});

	it("evicts a parked surface through the real close path after the idle TTL", () => {
		vi.useFakeTimers();
		try {
			const { win, closeMock, lifecycleEvents } = createKeepAliveWindow();
			install(win);
			(win as unknown as { close: () => void }).close();
			expect(closeMock).not.toHaveBeenCalled();

			vi.advanceTimersByTime(900_000);
			expect(closeMock).toHaveBeenCalledTimes(1);
			// The re-armed check stays pending while the surface is still
			// parked; a second TTL boundary retries the teardown.
			vi.advanceTimersByTime(900_000);
			expect(closeMock).toHaveBeenCalledTimes(2);
			expect(
				lifecycleEvents().filter((p) => p.event === "parked"),
			).toHaveLength(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not evict a surface that was reopened before the idle TTL", () => {
		vi.useFakeTimers();
		try {
			const { win, closeMock, fireEnvelope, style } = createKeepAliveWindow();
			install(win);
			(win as unknown as { close: () => void }).close();
			fireEnvelope({
				channel: SHELL_CHANNELS.surfaceOpen,
				sourceSurfaceId: "panel-1",
				targetSurfaceId: TARGET_EXT,
				payload: { extensionId: TARGET_EXT, params: {} },
			});
			expect(style.visibility).toBe("");

			vi.advanceTimersByTime(900_000 * 3);
			expect(closeMock).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});

	it("restarts the idle TTL when the surface parks again", () => {
		vi.useFakeTimers();
		try {
			const { win, closeMock, fireEnvelope } = createKeepAliveWindow();
			install(win);
			(win as unknown as { close: () => void }).close();
			vi.advanceTimersByTime(60_000);
			fireEnvelope({
				channel: SHELL_CHANNELS.surfaceOpen,
				sourceSurfaceId: "panel-1",
				targetSurfaceId: TARGET_EXT,
				payload: { extensionId: TARGET_EXT, params: {} },
			});
			(win as unknown as { close: () => void }).close();

			vi.advanceTimersByTime(899_999);
			expect(closeMock).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(closeMock).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	const fireLifecycleEvent = (
		fireEnvelope: (overrides?: Partial<SurfaceMessageEnvelope>) => void,
		event: string,
		extensionId: string,
	): void => {
		fireEnvelope({
			channel: SHELL_CHANNELS.surfaceLifecycle,
			payload: { event, extensionId, surfaceId: "peer" },
		});
	};

	it("publishes evict for the least-recently-parked peer beyond the cap", () => {
		const { win, fireEnvelope, allPayloads } = createKeepAliveWindow();
		install(win);
		for (let i = 1; i <= 6; i++) {
			fireLifecycleEvent(
				fireEnvelope,
				"parked",
				`app.ty-plus.dev.dialog-peer-${i}`,
			);
		}
		(win as unknown as { close: () => void }).close();
		// Lifecycle publishes are delivered twice in this mock (same as the
		// parked announce), so dedupe by target extensionId.
		const evictedIds = [
			...new Set(
				allPayloads()
					.filter((p) => p.event === "evict")
					.map((p) => p.extensionId),
			),
		];
		expect(evictedIds).toEqual(["app.ty-plus.dev.dialog-peer-1"]);
	});

	it("evicts the oldest peer and never the just-parked surface", () => {
		const { win, fireEnvelope, allPayloads, closeMock } =
			createKeepAliveWindow();
		install(win);
		for (let i = 1; i <= 6; i++) {
			fireLifecycleEvent(
				fireEnvelope,
				"parked",
				`app.ty-plus.dev.dialog-peer-${i}`,
			);
		}
		// Reopen peer-1 then park it again so it becomes the newest entry;
		// the next park still evicts the oldest peer, never self.
		fireLifecycleEvent(fireEnvelope, "ready", "app.ty-plus.dev.dialog-peer-1");
		fireLifecycleEvent(fireEnvelope, "parked", "app.ty-plus.dev.dialog-peer-1");
		(win as unknown as { close: () => void }).close();
		expect(closeMock).not.toHaveBeenCalled();
		const evictedIds = [
			...new Set(
				allPayloads()
					.filter((p) => p.event === "evict")
					.map((p) => p.extensionId),
			),
		];
		expect(evictedIds).toEqual(["app.ty-plus.dev.dialog-peer-2"]);
	});

	it("enforces the cap on received park announcements, not only on own park (Issue #970)", () => {
		const { win, fireEnvelope, allPayloads } = createKeepAliveWindow();
		install(win);
		// Seven peers announce parked while this surface stays visible.
		// Each surface enforces on its own park() only, so without
		// enforcement on received announcements the registry would settle
		// over cap with nobody left to evict.
		for (let i = 1; i <= 7; i++) {
			fireLifecycleEvent(
				fireEnvelope,
				"parked",
				`app.ty-plus.dev.dialog-peer-${i}`,
			);
		}
		const evictedIds = [
			...new Set(
				allPayloads()
					.filter((p) => p.event === "evict")
					.map((p) => p.extensionId),
			),
		];
		expect(evictedIds).toEqual(["app.ty-plus.dev.dialog-peer-1"]);
	});

	it("tears down through the real close path when evicted while parked", () => {
		const { win, closeMock, fireEnvelope } = createKeepAliveWindow();
		install(win);
		(win as unknown as { close: () => void }).close();
		expect(closeMock).not.toHaveBeenCalled();
		fireLifecycleEvent(fireEnvelope, "evict", TARGET_EXT);
		expect(closeMock).toHaveBeenCalledTimes(1);
	});

	it("ignores evict for other extensionIds and while visible", () => {
		const { win, closeMock, fireEnvelope } = createKeepAliveWindow();
		install(win);
		fireLifecycleEvent(fireEnvelope, "evict", "app.ty-plus.dev.dialog-presets");
		(win as unknown as { close: () => void }).close();
		// Visible->parked transition already happened; an evict for a
		// different extension must not close this surface.
		fireLifecycleEvent(fireEnvelope, "evict", "app.ty-plus.dev.dialog-presets");
		expect(closeMock).not.toHaveBeenCalled();
	});
});

describe("parked surface slot registry (Issue #920)", () => {
	const POOL_EXT = "app.ty-plus.dialog-preset-add-3";

	const createOpenerWindow = () => {
		const listeners = new Map<string, Array<(ev: { data: string }) => void>>();
		const win = {
			document: { readyState: "complete" },
			__adobe_cep__: {
				addEventListener: (
					type: string,
					handler: (ev: { data: string }) => void,
				) => {
					const list = listeners.get(type) ?? [];
					list.push(handler);
					listeners.set(type, list);
				},
				removeEventListener: () => {},
				dispatchEvent: () => {},
			},
		} as unknown as Window;
		const fireLifecycle = (
			event: "parked" | "ready" | "closing",
			extensionId: string,
		) => {
			const ev = {
				data: JSON.stringify(
					baseEnvelope({
						channel: SHELL_CHANNELS.surfaceLifecycle,
						payload: { event, extensionId, surfaceId: "s" },
					}),
				),
			};
			for (const handler of listeners.get("com.typlus.surfaceMessage") ?? []) {
				handler(ev);
			}
		};
		return { win, fireLifecycle };
	};

	it("claims a parked candidate in order and refuses a second claim", () => {
		const { win, fireLifecycle } = createOpenerWindow();
		// First claim installs the lifecycle subscription; announces that
		// arrive before it cannot be observed (same as production, where
		// openDialogSurface installs it on the first open).
		expect(claimParkedSurfaceExtensionId(win, [POOL_EXT])).toBeNull();
		fireLifecycle("parked", POOL_EXT);
		expect(
			claimParkedSurfaceExtensionId(win, [
				"app.ty-plus.dialog-preset-add",
				POOL_EXT,
			]),
		).toBe(POOL_EXT);
		expect(claimParkedSurfaceExtensionId(win, [POOL_EXT])).toBeNull();
	});

	it("returns null when no candidate is parked", () => {
		const { win } = createOpenerWindow();
		expect(claimParkedSurfaceExtensionId(win, [POOL_EXT])).toBeNull();
	});

	it("drops the slot on ready and closing events", () => {
		const { win, fireLifecycle } = createOpenerWindow();
		claimParkedSurfaceExtensionId(win, [POOL_EXT]);
		fireLifecycle("parked", POOL_EXT);
		fireLifecycle("ready", POOL_EXT);
		expect(claimParkedSurfaceExtensionId(win, [POOL_EXT])).toBeNull();

		fireLifecycle("parked", POOL_EXT);
		fireLifecycle("closing", POOL_EXT);
		expect(claimParkedSurfaceExtensionId(win, [POOL_EXT])).toBeNull();
	});
});
