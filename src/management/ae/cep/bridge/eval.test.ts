import { afterEach, describe, expect, test, vi } from "vitest";

import { evalScript } from "./eval";

const winWithEval = (
	impl: (script: string, cb?: (r: string) => void) => void,
): Window =>
	({
		__adobe_cep__: { evalScript: impl },
	}) as unknown as Window;

afterEach(() => {
	vi.useRealTimers();
});

describe("evalScript timeout", () => {
	test("rejects when the engine never answers within timeoutMs", async () => {
		vi.useFakeTimers();
		const win = winWithEval(() => {
			// wedged ExtendScript engine — callback never fires
		});
		const pending = evalScript(win, "1+1", 1_000);
		const assertion = expect(pending).rejects.toThrow(/timed out/);
		await vi.advanceTimersByTimeAsync(1_000);
		await assertion;
	});

	test("resolves normally when the callback lands before the deadline", async () => {
		const win = winWithEval((_script, cb) => cb?.("42"));
		await expect(evalScript(win, "1+1", 5_000)).resolves.toBe("42");
	});

	test("a late callback after the timeout cannot resurrect the result", async () => {
		vi.useFakeTimers();
		let lateCb: ((r: string) => void) | undefined;
		const win = winWithEval((_script, cb) => {
			lateCb = cb;
		});
		const pending = evalScript(win, "x", 1_000);
		const assertion = expect(pending).rejects.toThrow(/timed out/);
		await vi.advanceTimersByTimeAsync(1_000);
		lateCb?.("late-value");
		await assertion;
	});

	test("stays unbounded by default — no timer is armed without timeoutMs", async () => {
		vi.useFakeTimers();
		const win = winWithEval(() => {
			// never answers; with no timeoutMs the promise must remain pending
		});
		let settled = false;
		void evalScript(win, "1+1").then(
			() => (settled = true),
			() => (settled = true),
		);
		await vi.advanceTimersByTimeAsync(600_000);
		expect(settled).toBe(false);
	});
});
