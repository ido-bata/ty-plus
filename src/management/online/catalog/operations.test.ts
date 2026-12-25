import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { i18n } from "@/management/i18n/index";
import type {
	CatalogEntryFile,
	PresetDownloadRequest,
	PresetDownloadResult,
} from "@/management/online/contract";
import type { Preset } from "@/management/preset/contract";
import type { DownloadOptions, DownloadProgress } from "./operations";
import {
	downloadAndInstallPreset,
	importPreset,
	isPresetDownloadedLocally,
} from "./operations";

vi.mock("@/management/ae/cep/bridge/eval.ts", () => ({
	evalScript: vi.fn(),
}));

vi.mock("@/management/workspace/core/services", () => ({
	getDataServices: vi.fn(),
}));

import { evalScript } from "@/management/ae/cep/bridge/eval";
import { createCloudSyncService } from "@/management/online/catalog/sync";
import { isUuidLike } from "@/management/storage/ids";
import { getDataServices } from "@/management/workspace/core/services";

const systemPaths = {
	hostId: "AE",
	operatingSystem: "win",
	userSupportRoot: "C:/testbed/me/AppData/Roaming/Adobe",
	hostSupportRoot: "C:/testbed/me/AppData/Roaming/Adobe/Common",
	presetRoot: "C:/testbed/me/Documents/Adobe/Presets",
	scriptRoot: "C:/testbed/me/AppData/Roaming/Adobe/CEP/extensions",
	pluginRoot: "C:/Program Files/Adobe/Common/Plug-ins/7.0/MediaCore",
};

const asset = (name: string): CatalogEntryFile => ({
	name,
	size: 64,
	sha256: "0".repeat(64),
});

/** Catalog metadata a real search row would carry for a loose-file entry. */
const looseFileOptions = (
	fileName: string,
	overrides: Partial<DownloadOptions> = {},
): DownloadOptions => ({
	title: "Display Title",
	files: [asset(fileName)],
	revision: 1,
	...overrides,
});

describe("downloadAndInstallPreset (runtime install)", () => {
	const win = {} as Window;
	const cloudPresetId = "preset.cloud.example";

	type UpsertCall = { preset: Preset };

	const setupDataServices = (options: { existingLocals?: Preset[] } = {}) => {
		const localStore = options.existingLocals
			? [...options.existingLocals]
			: [];
		let stored: Preset | null = null;
		const presetRepo = {
			list: vi.fn(async () => localStore),
			listLocalPresets: vi.fn(() => localStore),
			getById: vi.fn(async (id: string) => {
				return localStore.find((row) => row.id === id) ?? undefined;
			}),
			upsertLocalPreset: vi.fn(async (preset: Preset) => {
				stored = preset;
				localStore.push(preset);
			}),
			upsertLocalPresets: vi.fn(async (presets: Preset[]) => {
				localStore.push(...presets);
			}),
			removeLocalPreset: vi.fn(async (id: string) => {
				const index = localStore.findIndex((row) => row.id === id);
				if (index >= 0) localStore.splice(index, 1);
			}),
		};
		const gateway = {
			provider: "supabase" as const,
			resolvePreset: vi.fn(),
			downloadPreset: vi.fn(
				async (
					request: PresetDownloadRequest,
				): Promise<PresetDownloadResult> => ({
					bytesWritten: 64,
					sha256: "0".repeat(64),
					finalUrl: "https://cdn.example.com/presets/asset.ffx",
					destination: request.destination,
				}),
			),
		};
		vi.mocked(getDataServices).mockReturnValue({
			gateway,
			cloudSync: createCloudSyncService({ gateway }),
			presetRepo,
			resolveSystemPaths: () => systemPaths,
			bootMode: "live" as const,
		});
		return {
			presetRepo,
			gateway,
			getStored: () => stored as UpsertCall["preset"] | null,
		};
	};

	beforeEach(() => {
		vi.mocked(getDataServices).mockReset();
		vi.mocked(evalScript).mockReset();
		vi.mocked(evalScript).mockImplementation(async (_win, source) =>
			String(source).includes("Folder.userData") ? "/testbed/support" : "true",
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("assigns a bare UUID id and installs under the content-id/revision destination", async () => {
		const harness = setupDataServices();
		const result = await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("My Asset.ffx"),
		);
		expect(isUuidLike(result.preset.id)).toBe(true);
		expect(result.preset.id.startsWith("downloaded_")).toBe(false);
		expect(result.preset.id).not.toContain(cloudPresetId);
		expect(harness.gateway.downloadPreset).toHaveBeenCalledWith({
			presetId: cloudPresetId,
			destination: `downloads/${cloudPresetId}-r1/My Asset.ffx`,
		});
		expect(result.preset.filePath).toBe(
			`/testbed/support/ty-plus/downloads/${cloudPresetId}-r1/My Asset.ffx`,
		);
		expect(result.preset.type).toBe("preset");
	});

	it("persists the source cloud presetId in data.sourceCatalogId", async () => {
		const harness = setupDataServices();
		await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("My Asset.ffx"),
		);
		const stored = harness.getStored();
		expect(stored).not.toBeNull();
		expect(stored?.data?.sourceCatalogId).toBe(cloudPresetId);
	});

	it("a rejected download (corrupt bytes / hash mismatch) never registers a preset", async () => {
		const harness = setupDataServices();
		harness.gateway.downloadPreset.mockRejectedValue(
			new Error("sha256 mismatch"),
		);
		await expect(
			downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("My Asset.ffx"),
			),
		).rejects.toThrow("sha256 mismatch");
		expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
		// No completion alert either — the user must not see "downloaded".
		const alertCalls = vi
			.mocked(evalScript)
			.mock.calls.filter(([source]) => String(source).includes("alert("));
		expect(alertCalls).toHaveLength(0);
	});

	it("two distinct content ids never share a destination even with identical titles and file names", async () => {
		const harness = setupDataServices();
		await downloadAndInstallPreset(
			win,
			"entry.alpha",
			undefined,
			looseFileOptions("Same Name.ffx", { title: "Same Title" }),
		);
		await downloadAndInstallPreset(
			win,
			"entry.beta",
			undefined,
			looseFileOptions("Same Name.ffx", { title: "Same Title" }),
		);
		const calls = vi.mocked(harness.gateway.downloadPreset).mock.calls;
		expect(calls[0]?.[0].destination).toBe(
			"downloads/entry.alpha-r1/Same Name.ffx",
		);
		expect(calls[1]?.[0].destination).toBe(
			"downloads/entry.beta-r1/Same Name.ffx",
		);
	});

	it("derives the preset type from the declared file extension, not the category", async () => {
		const harness = setupDataServices();
		await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("helper.jsx", { category: "preset" }),
		);
		expect(harness.gateway.downloadPreset).toHaveBeenCalledWith({
			presetId: cloudPresetId,
			destination: `downloads/${cloudPresetId}-r1/helper.jsx`,
		});
		const stored = harness.getStored();
		expect(stored?.type).toBe("script");
		expect(stored?.filePath).toBe(
			`/testbed/support/ty-plus/downloads/${cloudPresetId}-r1/helper.jsx`,
		);
		expect(stored?.data?.sourceCatalogId).toBe(cloudPresetId);
	});

	it("stores descriptionImage as the gallery URL and prefixed description without fetching the body", async () => {
		const harness = setupDataServices();
		const fetcher = vi.fn();
		const originalFetch = globalThis.fetch;
		globalThis.fetch = fetcher as unknown as typeof globalThis.fetch;
		try {
			await downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("My Asset.ffx", {
					description: "cloud description",
					thumbnailUrl: "https://cdn.example.com/thumbs/MyPreset.png",
				}),
			);
			const stored = harness.getStored();
			expect(stored?.descriptionImage).toBe(
				"https://cdn.example.com/thumbs/MyPreset.png",
			);
			expect(stored?.description).toBe(
				i18n.t("online:catalog.downloadedDescription", {
					description: "cloud description",
				}),
			);
			// NET-010: the preset body is downloaded inside the Rust runtime.
			expect(fetcher).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	it("emits stage progress events without any network body transfer", async () => {
		const _harness = setupDataServices();
		const events: DownloadProgress[] = [];
		await downloadAndInstallPreset(
			win,
			cloudPresetId,
			(event) => events.push(event),
			looseFileOptions("My Asset.ffx"),
		);
		expect(events.map((e) => e.stage)).toContain("fetch");
		expect(events.map((e) => e.stage)).toContain("download");
		expect(events.map((e) => e.stage)).toContain("register");
		expect(
			events.every((e) => e.bytesLoaded === undefined || e.bytesTotal === 0),
		).toBe(true);
	});

	it("throws when the runtime download is unavailable", async () => {
		const harness = setupDataServices();
		delete (harness.gateway as { downloadPreset?: unknown }).downloadPreset;
		await expect(downloadAndInstallPreset(win, cloudPresetId)).rejects.toThrow(
			i18n.t("online:catalog.downloadUnavailable"),
		);
	});

	it.each([
		["archive (.zip)", [asset("vintage-film-look.zip")]],
		["native plugin (.aex)", [asset("effect.aex")]],
		["multi-file payload", [asset("a.jsx"), asset("b.jsx")]],
		["missing files metadata", undefined],
		["unsafe file name", [asset("../escape.jsx")]],
	] as const)(
		"rejects %s explicitly — no download, no registration, no success alert",
		async (_label, files) => {
			const harness = setupDataServices();
			await expect(
				downloadAndInstallPreset(win, cloudPresetId, undefined, {
					title: "Display Title",
					files: files as CatalogEntryFile[] | undefined,
					revision: 1,
				}),
			).rejects.toThrow(i18n.t("online:catalog.downloadUnsupported"));
			expect(harness.gateway.downloadPreset).not.toHaveBeenCalled();
			expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
			const alertCalls = vi
				.mocked(evalScript)
				.mock.calls.filter(([source]) => String(source).includes("alert("));
			expect(alertCalls).toHaveLength(0);
		},
	);
});

describe("importPreset / isPresetDownloadedLocally (UUID dedup)", () => {
	const win = {} as Window;
	const cloudPresetId = "preset.cloud.dedup";

	beforeEach(() => {
		vi.mocked(getDataServices).mockReset();
		vi.mocked(evalScript).mockReset();
		vi.mocked(evalScript).mockResolvedValue("true");
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	const seedLocalWith = (preset: Preset) => {
		const locals: Preset[] = [preset];
		const presetRepo = {
			list: vi.fn(async () => locals),
			listLocalPresets: vi.fn(() => locals),
			getById: vi.fn(async (id: string) => locals.find((row) => row.id === id)),
			upsertLocalPreset: vi.fn(async (p: Preset) => {
				locals.push(p);
			}),
			upsertLocalPresets: vi.fn(async (presets: Preset[]) => {
				locals.push(...presets);
			}),
			removeLocalPreset: vi.fn(async (id: string) => {
				const index = locals.findIndex((row) => row.id === id);
				if (index >= 0) locals.splice(index, 1);
			}),
		};
		const gateway = {
			provider: "supabase" as const,
			resolvePreset: vi.fn(),
			downloadPreset: vi.fn(),
		};
		vi.mocked(getDataServices).mockReturnValue({
			gateway,
			cloudSync: createCloudSyncService({ gateway }),
			presetRepo,
			resolveSystemPaths: () => systemPaths,
			bootMode: "live" as const,
		});
	};

	it("isPresetDownloadedLocally finds a row by data.sourceCatalogId (UUID id)", async () => {
		const localId = "11111111-2222-4333-8444-555555555555";
		seedLocalWith({
			id: localId,
			type: "preset",
			title: "Already downloaded",
			filePath: "C:/testbed/me/Documents/Adobe/Presets/ty-plus/downloads/x.ffx",
			data: { sourceCatalogId: cloudPresetId },
		});
		const result = await isPresetDownloadedLocally(cloudPresetId);
		expect(result).toBe(true);
	});

	it("isPresetDownloadedLocally returns false when no local row matches", async () => {
		seedLocalWith({
			id: "11111111-2222-4333-8444-555555555555",
			type: "preset",
			title: "Unrelated",
			filePath: "C:/testbed/me/Documents/Adobe/Presets/ty-plus/downloads/x.ffx",
			data: { sourceCatalogId: "preset.cloud.unrelated" },
		});
		const result = await isPresetDownloadedLocally(cloudPresetId);
		expect(result).toBe(false);
	});

	it("importPreset short-circuits (returns true) when a downloaded row already exists", async () => {
		const localId = "11111111-2222-4333-8444-555555555555";
		seedLocalWith({
			id: localId,
			type: "preset",
			title: "Already downloaded",
			filePath: "C:/testbed/me/Documents/Adobe/Presets/ty-plus/downloads/x.ffx",
			data: { sourceCatalogId: cloudPresetId },
		});
		// importPreset must not trigger any download side-effects on a hit.
		const originalFetch = globalThis.fetch;
		const fetcher = vi.fn();
		globalThis.fetch = fetcher as unknown as typeof globalThis.fetch;
		try {
			const result = await importPreset(win, cloudPresetId);
			expect(result).toBe(true);
			expect(fetcher).not.toHaveBeenCalled();
		} finally {
			globalThis.fetch = originalFetch;
		}
	});
});
