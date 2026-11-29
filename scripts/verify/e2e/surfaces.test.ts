import { describe, expect, it } from "vitest";

import { waitForDebugPortFree } from "./surfaces";

describe("waitForDebugPortFree", () => {
	it("returns once the port stops being bound", async () => {
		// First poll sees bound, second sees free.
		let calls = 0;
		await waitForDebugPortFree(9100, 5_000, 1, async () => {
			calls += 1;
			return calls === 1;
		});
		expect(calls).toBe(2);
	});

	it("throws a diagnostic naming the port when it never frees", async () => {
		await expect(
			waitForDebugPortFree(8971, 30, 5, async () => true),
		).rejects.toThrow(/port 8971/);
	});

	it("returns immediately when the port is already free", async () => {
		let calls = 0;
		await waitForDebugPortFree(8971, 5_000, 1, async () => {
			calls += 1;
			return false;
		});
		expect(calls).toBe(1);
	});
});
