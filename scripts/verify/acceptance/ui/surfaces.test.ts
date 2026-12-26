import { describe, expect, it } from "vitest";

import type { LiveSurface } from "./surfaces";
import { surfaceVisibility, waitForDebugPortFree } from "./surfaces";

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

describe("surfaceVisibility", () => {
	const surface = (webSocketDebuggerUrl?: string): LiveSurface =>
		({
			extensionId: "app.ty-plus.dev.dialog-settings",
			port: 9170,
			surfaceId: "dialog-settings",
			kind: "dialog",
			target: { type: "page", webSocketDebuggerUrl },
		}) as LiveSurface;

	it("reports unknown when the target has no websocket", async () => {
		await expect(surfaceVisibility(surface(), 1_000)).resolves.toBe("unknown");
	});

	it("reports unknown when the endpoint is unreachable", async () => {
		await expect(
			surfaceVisibility(surface("ws://127.0.0.1:1"), 1_000),
		).resolves.toBe("unknown");
	});
});
