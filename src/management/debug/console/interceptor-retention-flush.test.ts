// @vitest-environment happy-dom

/**
 * Issue #866: the shared-log retention write used to be a single
 * fire-and-forget `evalScript` per debounce window — a transport timeout
 * dropped the write permanently. The retention flush scheduler retries
 * with capped backoff and re-reads `_messages` on every attempt, so the
 * CEP shared store converges to the latest buffer even when no new
 * console.* arrives and even while writes keep failing transiently.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Mocks ───────────────────────────────────────────────────────────────────

const cepState = {
	/** Number of upcoming `ty_plus_debug_logs_v1` writes that should throw. */
	failWrites: 0,
};

const logWrites: Array<{ key: string; payload: unknown }> = [];

vi.mock("@/management/storage/cep", () => ({
	setCepSharedData: vi.fn(
		async (_win: Window, key: string, value: unknown) => {
			if (key === "ty_plus_debug_logs_v1") {
				logWrites.push({ key, payload: value });
				if (cepState.failWrites > 0) {
					cepState.failWrites -= 1;
					throw new Error("CEP evalScript timeout");
				}
			}
		},
	),
	getCepSharedData: vi.fn(async () => null),
	deleteCepSharedData: vi.fn(async () => {}),
	setCepSharedDataMax: vi.fn(
		async (_win: Window, _key: string, value: unknown) => value,
	),
}));

vi.mock("@/management/ae/cep/transport", () => ({
	createCepSurfaceTransport: () => ({
		publish: vi.fn(async () => {}),
		subscribe: vi.fn(() => () => {}),
	}),
}));

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

const flushMicrotasks = async (): Promise<void> => {
	await Promise.resolve();
	await Promise.resolve();
	await Promise.resolve();
};

const installCsInterfaceStub = (): void => {
	class FakeCSInterface {
		getApplicationID() {
			return "AEFT";
		}
		getExtensionID() {
			return "app.ty-plus";
		}
		dispatchEvent() {}
	}
	(window as unknown as { CSInterface?: unknown }).CSInterface =
		FakeCSInterface;
};

const payloadTexts = (write: { payload: unknown } | undefined): string[] => {
	const payload = write?.payload;
	if (!Array.isArray(payload)) return [];
	return payload
		.map((entry) =>
			typeof entry === "object" && entry !== null
				? String((entry as { text?: unknown }).text ?? "")
				: "",
		)
		.filter((text) => text.length > 0);
};

describe("retention flush scheduler (Issue #866)", () => {
	beforeEach(() => {
		vi.resetModules();
		cepState.failWrites = 0;
		logWrites.length = 0;
		installCsInterfaceStub();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it("retries a failed retention write and converges to the latest buffer", async () => {
		const { enableInterceptor, enableCepBroadcast } = await import(
			"./interceptor"
		);
		enableInterceptor();
		enableCepBroadcast(window);

		// First two write attempts fail (evalScript timeout); the third
		// must succeed and carry every message emitted so far.
		cepState.failWrites = 2;
		console.log("retention-msg-a");
		await flushMicrotasks();
		// Let the 100ms debounce fire and the first attempt fail.
		await sleep(200);
		await flushMicrotasks();
		// A message arriving while the scheduler is backing off must be
		// included in the converged write, not lost.
		console.log("retention-msg-b");
		await flushMicrotasks();
		// Backoff: 250ms then 500ms before attempts 2 and 3.
		await sleep(1500);
		await flushMicrotasks();

		expect(logWrites.length).toBeGreaterThanOrEqual(3);
		const last = logWrites[logWrites.length - 1];
		const texts = payloadTexts(last);
		expect(texts.some((t) => t.includes("retention-msg-a"))).toBe(true);
		expect(texts.some((t) => t.includes("retention-msg-b"))).toBe(true);
	});

	it("coalesces broadcasts during an in-flight write into a follow-up flush", async () => {
		const { enableInterceptor, enableCepBroadcast } = await import(
			"./interceptor"
		);
		const cep = await import("@/management/storage/cep");
		const setCepSharedData = cep.setCepSharedData as ReturnType<typeof vi.fn>;

		enableInterceptor();
		enableCepBroadcast(window);

		// Hold the first write open so a second broadcast lands while the
		// flush is in flight.
		const gate: { release: (() => void) | null } = { release: null };
		setCepSharedData.mockImplementationOnce(
			async (_win: Window, key: string, value: unknown) => {
				if (key === "ty_plus_debug_logs_v1") {
					logWrites.push({ key, payload: value });
				}
				await new Promise<void>((resolve) => {
					gate.release = resolve;
				});
			},
		);

		console.log("inflight-msg-a");
		await flushMicrotasks();
		await sleep(200); // debounce fires; first write is now pending
		console.log("inflight-msg-b");
		await flushMicrotasks();
		gate.release?.();
		// Dirty follow-up flush runs 100ms after the first settles.
		await sleep(600);
		await flushMicrotasks();

		expect(logWrites.length).toBeGreaterThanOrEqual(2);
		const texts = payloadTexts(logWrites[logWrites.length - 1]);
		expect(texts.some((t) => t.includes("inflight-msg-a"))).toBe(true);
		expect(texts.some((t) => t.includes("inflight-msg-b"))).toBe(true);
	});
});
