// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { i18n } from "@/management/i18n/index";
import {
	CatalogDownloadOutcomeUnknownError,
	downloadAndInstallPreset,
	searchCatalog,
	syncCatalog,
} from "@/management/online/catalog/operations";
import type { PresetSearchItem } from "@/management/online/contract";
import type { Preset } from "@/management/preset/contract";
import { notifyPanelsAfterPresetSave } from "@/management/workspace/placement/disk/notifyPanelsAfterPresetSave";
import { PresetLibrary } from "./Dialog";

vi.mock("@/management/online/catalog/operations", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("@/management/online/catalog/operations")
	>()),
	downloadAndInstallPreset: vi.fn(),
	searchCatalog: vi.fn(),
	syncCatalog: vi.fn(),
}));
vi.mock("@/management/workspace/core/services", () => ({
	getDataServices: vi.fn(),
	tryGetDataServices: vi.fn(() => null),
}));
vi.mock(
	"@/management/workspace/placement/disk/notifyPanelsAfterPresetSave",
	() => ({
		notifyPanelsAfterPresetSave: vi.fn(),
	}),
);

const catalogItem: PresetSearchItem = {
	presetId: "work-area",
	name: "Fit Work Area",
	revision: 1,
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	publishedAt: "2026-12-23T00:00:00Z",
	files: [{ name: "work-area.jsx", size: 12, sha256: "0".repeat(64) }],
};

const preset: Preset = {
	id: "11111111-2222-4333-8444-555555555555",
	title: catalogItem.name,
	type: "script",
	filePath: "/support/ty-plus/downloads/work-area-r1/work-area.jsx",
	data: { sourceCatalogId: catalogItem.presetId },
};

beforeEach(() => {
	vi.resetAllMocks();
	vi.mocked(searchCatalog).mockResolvedValue({ items: [catalogItem] });
});

afterEach(cleanup);

it("handles one download and shows saved status even when panel notification fails", async () => {
	let finishDownload: (
		result: Awaited<ReturnType<typeof downloadAndInstallPreset>>,
	) => void = () => {};
	vi.mocked(downloadAndInstallPreset).mockReturnValue(
		new Promise((resolve) => {
			finishDownload = resolve;
		}),
	);
	let rejectNotification: (error: Error) => void = () => {};
	vi.mocked(notifyPanelsAfterPresetSave).mockReturnValue(
		new Promise((_resolve, reject) => {
			rejectNotification = reject;
		}),
	);
	const { findByTitle, findByRole, getByRole } = render(<PresetLibrary />);
	const downloadButton = await findByTitle("Download");
	fireEvent.click(downloadButton);
	fireEvent.click(downloadButton);
	expect(downloadAndInstallPreset).toHaveBeenCalledTimes(1);
	await act(async () => finishDownload({ preset, alreadyInstalled: false }));

	expect(await findByRole("status")).toHaveTextContent(
		i18n.t("online:catalog.downloadComplete"),
	);
	expect(await findByTitle("Already downloaded")).toBeDisabled();
	expect(notifyPanelsAfterPresetSave).toHaveBeenCalledExactlyOnceWith(window, {
		sourceSurfaceId: "dialog-preset-library",
		catalogRefIds: [preset.id],
	});
	expect(syncCatalog).toHaveBeenCalledTimes(1);
	await act(async () =>
		rejectNotification(new Error("placement refresh failed")),
	);
	expect(getByRole("status")).toHaveTextContent(
		i18n.t("online:catalog.downloadComplete"),
	);
});

it.each([
	[
		() => new Error("Worker failure"),
		() =>
			i18n.t("online:catalog.downloadFailed", { message: "Worker failure" }),
	],
	[
		() => new CatalogDownloadOutcomeUnknownError(),
		() => i18n.t("online:catalog.downloadOutcomeUnknown"),
	],
])(
	"clears the pending state and waits for another explicit download after an error",
	async (error, message) => {
		vi.mocked(downloadAndInstallPreset).mockRejectedValueOnce(error());
		vi.mocked(downloadAndInstallPreset).mockResolvedValueOnce({
			preset,
			alreadyInstalled: false,
		});
		const { findByTitle, findByRole } = render(<PresetLibrary />);
		const downloadButton = await findByTitle("Download");
		fireEvent.click(downloadButton);
		expect(await findByRole("alert")).toHaveTextContent(message());
		expect(notifyPanelsAfterPresetSave).not.toHaveBeenCalled();
		expect(downloadAndInstallPreset).toHaveBeenCalledTimes(1);
		fireEvent.click(await findByTitle("Download"));
		expect(await findByRole("status")).toHaveTextContent(
			i18n.t("online:catalog.downloadComplete"),
		);
		expect(downloadAndInstallPreset).toHaveBeenCalledTimes(2);
	},
);
