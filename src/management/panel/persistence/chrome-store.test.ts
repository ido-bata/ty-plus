import { beforeEach, describe, expect, it, vi } from "vitest";

const { files } = vi.hoisted(() => ({
	files: new Map<string, unknown>(),
}));

const fileKey = (key: string, args: readonly unknown[]): string =>
	`${key}:${JSON.stringify(args)}`;

vi.mock("@/management/storage/persistence/io", () => ({
	readJson: vi.fn(
		async (_win: Window, key: string, ...args: unknown[]) =>
			(files.get(fileKey(key, args)) as Record<string, unknown> | undefined) ??
			null,
	),
	writeJson: vi.fn(
		async (_win: Window, key: string, payload: unknown, ...args: unknown[]) => {
			files.set(fileKey(key, args), payload);
		},
	),
	readJsonText: vi.fn(async () => null),
}));

vi.mock("@/management/setting/persistence/roots/tyPlusManagedRoot.ts", () => ({
	resolveTyPlusManagedRootForPersistence: vi.fn(async () => "/managed/ty-plus"),
}));

vi.mock("@/management/storage/workspace/store", () => ({
	readSettings: vi.fn(async () => null),
}));

import type { CpPersistedState } from "@/management/panel/control/types";
import {
	loadPanelChromeControlPanel,
	savePanelChromeControlPanel,
} from "./chrome-store";

const win = {} as Window;

const cp = (over: Partial<CpPersistedState> = {}): CpPersistedState => ({
	position: "top-left",
	orientation: "vertical",
	collapsed: true,
	...over,
});

describe("savePanelChromeControlPanel", () => {
	beforeEach(() => files.clear());

	it("round-trips control panel state through panels/panel-N.json", async () => {
		const state = cp();
		await savePanelChromeControlPanel(win, "panel-3", state);
		await expect(loadPanelChromeControlPanel(win, "panel-3")).resolves.toEqual(
			state,
		);
	});

	it("does not leak panel-1 state into other panels", async () => {
		await savePanelChromeControlPanel(win, "panel-1", cp({ collapsed: true }));
		await expect(
			loadPanelChromeControlPanel(win, "panel-2"),
		).resolves.toBeNull();
	});

	it("writes the legacy shared file only for panel-1", async () => {
		await savePanelChromeControlPanel(win, "panel-3", cp());
		expect(files.has(fileKey("controlPanel", []))).toBe(false);

		await savePanelChromeControlPanel(win, "panel-1", cp());
		expect(files.get(fileKey("controlPanel", []))).toEqual(cp());
	});

	it("preserves unknown top-level keys and drops stale flat cp keys", async () => {
		files.set(fileKey("panelChrome", [2]), {
			version: 1,
			controlPanel: cp({ collapsed: false }),
			custom: { keep: true },
			position: "bottom-right",
		});

		await savePanelChromeControlPanel(win, "panel-2", cp({ collapsed: true }));

		const doc = files.get(fileKey("panelChrome", [2])) as Record<
			string,
			unknown
		>;
		expect(doc.custom).toEqual({ keep: true });
		expect(doc.position).toBeUndefined();
		expect(doc.controlPanel).toEqual(cp({ collapsed: true }));
	});

	it("falls back to the legacy shared write for unknown panel ids", async () => {
		await savePanelChromeControlPanel(win, "dialog-1", cp());
		expect(files.get(fileKey("controlPanel", []))).toEqual(cp());
		expect(files.has(fileKey("panelChrome", [1]))).toBe(false);
	});
});
