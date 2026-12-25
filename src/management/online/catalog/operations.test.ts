import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { i18n } from "@/management/i18n/index";
import { OperationWorkerAttemptError } from "@/management/ipc/operation-worker/runner/executor";
import type {
	CatalogEntryFile,
	PresetDownloadRequest,
	PresetDownloadResult,
} from "@/management/online/contract";
import type { Preset } from "@/management/preset/contract";
import {
	CatalogDownloadOutcomeUnknownError,
	type DownloadOptions,
	type DownloadProgress,
	downloadAndInstallPreset,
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
		vi.mocked(evalScript).mockResolvedValue("/testbed/support");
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
			looseFileOptions("My-Asset.ffx"),
		);
		expect(isUuidLike(result.preset.id)).toBe(true);
		expect(evalScript).toHaveBeenCalledExactlyOnceWith(
			win,
			"Folder.userData.fsName",
			10_000,
		);
		expect(result.preset.id.startsWith("downloaded_")).toBe(false);
		expect(result.preset.id).not.toContain(cloudPresetId);
		expect(harness.gateway.downloadPreset).toHaveBeenCalledWith({
			presetId: cloudPresetId,
			destination: `downloads/${cloudPresetId}-r1/My-Asset.ffx`,
			expected: {
				revision: 1,
				fileName: "My-Asset.ffx",
				sizeBytes: 64,
				sha256: "0".repeat(64),
			},
		});
		expect(result.preset.filePath).toBe(
			`/testbed/support/ty-plus/downloads/${cloudPresetId}-r1/My-Asset.ffx`,
		);
		expect(result.preset.type).toBe("preset");
	});

	it("persists the source cloud presetId in data.sourceCatalogId", async () => {
		const harness = setupDataServices();
		await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("My-Asset.ffx"),
		);
		const stored = harness.getStored();
		expect(stored).not.toBeNull();
		expect(stored?.data?.sourceCatalogId).toBe(cloudPresetId);
	});

	it("reuses the registered preset on a second download request", async () => {
		const harness = setupDataServices();
		const options = looseFileOptions("preset.ffx");
		const first = await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			options,
		);
		const second = await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			options,
		);
		expect(first.alreadyInstalled).toBe(false);
		expect(second).toEqual({ preset: first.preset, alreadyInstalled: true });
		expect(harness.gateway.downloadPreset).toHaveBeenCalledTimes(1);
		expect(harness.presetRepo.upsertLocalPreset).toHaveBeenCalledTimes(1);
	});

	it("preserves a previously installed local preset at its recorded path", async () => {
		const existing: Preset = {
			id: "11111111-2222-4333-8444-555555555555",
			type: "preset",
			title: "My renamed local preset",
			filePath: "/testbed/support/ty-plus/downloads/earlier-location.ffx",
			data: { sourceCatalogId: cloudPresetId },
		};
		const harness = setupDataServices({ existingLocals: [existing] });
		const result = await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("preset.ffx", { revision: 2 }),
		);
		expect(result).toEqual({ preset: existing, alreadyInstalled: true });
		expect(evalScript).not.toHaveBeenCalled();
		expect(harness.gateway.downloadPreset).not.toHaveBeenCalled();
		expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
	});

	it("reports success when the record is readable after a write error", async () => {
		const harness = setupDataServices();
		const save = harness.presetRepo.upsertLocalPreset.getMockImplementation();
		harness.presetRepo.upsertLocalPreset.mockImplementationOnce(async (row) => {
			await save?.(row);
			throw new Error("write acknowledgement lost");
		});
		const result = await downloadAndInstallPreset(
			win,
			cloudPresetId,
			undefined,
			looseFileOptions("preset.ffx"),
		);
		expect(result.preset).toEqual(harness.getStored());
	});

	it("reports an unknown outcome when the written record cannot be read", async () => {
		const harness = setupDataServices();
		harness.presetRepo.getById.mockRejectedValueOnce(
			new Error("read timed out"),
		);
		await expect(
			downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("preset.ffx"),
			),
		).rejects.toBeInstanceOf(CatalogDownloadOutcomeUnknownError);
		expect(harness.presetRepo.upsertLocalPreset).toHaveBeenCalledTimes(1);
		expect(harness.gateway.downloadPreset).toHaveBeenCalledTimes(1);
	});

	it("reports an unknown outcome when the accepted worker times out", async () => {
		const harness = setupDataServices();
		harness.gateway.downloadPreset.mockRejectedValueOnce(
			new OperationWorkerAttemptError("timeout", undefined, {
				accepted: true,
				commitObserved: true,
				retryEligible: false,
			}),
		);
		await expect(
			downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("preset.ffx"),
			),
		).rejects.toBeInstanceOf(CatalogDownloadOutcomeUnknownError);
		expect(harness.gateway.downloadPreset).toHaveBeenCalledTimes(1);
		expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
	});

	it("never starts a mutation if the host path read times out", async () => {
		const harness = setupDataServices();
		vi.mocked(evalScript).mockRejectedValueOnce(
			new Error("evalScript timed out"),
		);
		await expect(
			downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("preset.ffx"),
			),
		).rejects.toThrow("evalScript timed out");
		expect(harness.gateway.downloadPreset).not.toHaveBeenCalled();
		expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
	});

	it.each([
		{ bytesWritten: 63 },
		{ sha256: "1".repeat(64) },
		{ destination: "downloads/another.ffx" },
	])(
		"rejects a successful response with the wrong receipt: %o",
		async (mismatch) => {
			const harness = setupDataServices();
			harness.gateway.downloadPreset.mockImplementation(async (request) => ({
				bytesWritten: 64,
				sha256: "0".repeat(64),
				finalUrl: "https://cdn.example.com/presets/asset.ffx",
				destination: request.destination,
				...mismatch,
			}));
			await expect(
				downloadAndInstallPreset(
					win,
					cloudPresetId,
					undefined,
					looseFileOptions("preset.ffx"),
				),
			).rejects.toThrow();
			expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
		},
	);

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
				looseFileOptions("My-Asset.ffx"),
			),
		).rejects.toThrow("sha256 mismatch");
		expect(harness.presetRepo.upsertLocalPreset).not.toHaveBeenCalled();
		expect(evalScript).toHaveBeenCalledExactlyOnceWith(
			win,
			"Folder.userData.fsName",
			10_000,
		);
	});

	it("two distinct content ids never share a destination even with identical titles and file names", async () => {
		const harness = setupDataServices();
		await downloadAndInstallPreset(
			win,
			"entry.alpha",
			undefined,
			looseFileOptions("Same-Name.ffx", { title: "Same Title" }),
		);
		await downloadAndInstallPreset(
			win,
			"entry.beta",
			undefined,
			looseFileOptions("Same-Name.ffx", { title: "Same Title" }),
		);
		const calls = vi.mocked(harness.gateway.downloadPreset).mock.calls;
		expect(calls[0]?.[0].destination).toBe(
			"downloads/entry.alpha-r1/Same-Name.ffx",
		);
		expect(calls[1]?.[0].destination).toBe(
			"downloads/entry.beta-r1/Same-Name.ffx",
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
			expected: {
				revision: 1,
				fileName: "helper.jsx",
				sizeBytes: 64,
				sha256: "0".repeat(64),
			},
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
				looseFileOptions("My-Asset.ffx", {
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
			looseFileOptions("My-Asset.ffx"),
		);
		expect(events.map((e) => e.stage)).toContain("fetch");
		expect(events.map((e) => e.stage)).toContain("download");
		expect(events.map((e) => e.stage)).toContain("register");
		expect(events.find((event) => event.stage === "download")).toEqual({
			stage: "download",
			bytesLoaded: 0,
			bytesTotal: 64,
		});
	});

	it("throws when the runtime download is unavailable", async () => {
		const harness = setupDataServices();
		delete (harness.gateway as { downloadPreset?: unknown }).downloadPreset;
		await expect(
			downloadAndInstallPreset(
				win,
				cloudPresetId,
				undefined,
				looseFileOptions("preset.ffx"),
			),
		).rejects.toThrow(i18n.t("online:catalog.downloadUnavailable"));
	});

	it.each([
		["archive (.zip)", [asset("vintage-film-look.zip")]],
		["native plugin (.aex)", [asset("effect.aex")]],
		["multi-file payload", [asset("a.jsx"), asset("b.jsx")]],
		["missing files metadata", undefined],
		["unsafe file name", [asset("../escape.jsx")]],
	] as const)(
		"rejects %s before talking to the host or registering",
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
			expect(evalScript).not.toHaveBeenCalled();
		},
	);
});
