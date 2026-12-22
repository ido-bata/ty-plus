import { describe, expect, it } from "vitest";

import {
	getCachedPresetToolHandoffPayload,
	primePresetToolHandoffPayloadCache,
} from "@/management/preset/requests/toolHandoffFile";

describe("preset tool handoff payload cache", () => {
	it("serves the most recently primed payload, stripped of envelope keys", () => {
		primePresetToolHandoffPayloadCache({
			openerSurfaceId: "panel-1",
			presetToolSurfaceId: "dialog-preset-add",
			presetTemplate: "easing",
			targetExtensionId: "app.ty-plus.dev.dialog-preset-add-3",
			writtenAt: 123,
		});
		expect(getCachedPresetToolHandoffPayload()).toEqual({
			openerSurfaceId: "panel-1",
			presetTemplate: "easing",
		});

		// A keep-alive reopen primes the cache again — the previous open's
		// payload must not leak through (Issue #926).
		primePresetToolHandoffPayloadCache({
			openerSurfaceId: "panel-2",
			presetToolSurfaceId: "dialog-preset-create",
			presetTemplate: "easing",
			presetType: "script",
		});
		expect(getCachedPresetToolHandoffPayload()).toEqual({
			openerSurfaceId: "panel-2",
			presetTemplate: "easing",
			presetType: "script",
		});
	});
});
