// @vitest-environment happy-dom

import {
	act,
	cleanup,
	fireEvent,
	render,
	renderHook,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/management/i18n/index";
import type { PresetSearchItem } from "@/management/online/contract";
import { CatalogPackageError } from "@/management/online/contract";
import {
	checkCatalogPackageUpdates,
	installCatalogPackage,
	listInstalledPackages,
	uninstallCatalogPackage,
} from "@/management/online/packages";
import {
	derivePackageState,
	isCatalogPackageCompatible,
	isCatalogPackageEntry,
	useCatalogPackages,
} from "./usePackages";

vi.mock("@/management/online/packages", () => ({
	installCatalogPackage: vi.fn(),
	listInstalledPackages: vi.fn(),
	checkCatalogPackageUpdates: vi.fn(),
	uninstallCatalogPackage: vi.fn(),
}));

const pluginItem: PresetSearchItem = {
	presetId: "lower-third-pack",
	revision: 1,
	name: "Lower Third Pack",
	type: "plugin",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	publishedAt: "2026-12-01T00:00:00Z",
	creatorId: "creator-42",
};

const presetItem: PresetSearchItem = {
	...pluginItem,
	presetId: "vintage-film-look",
	name: "Vintage Film Look",
	type: "preset",
	creatorId: undefined,
};

const installedRecord = {
	contentId: "lower-third-pack",
	revision: 1,
	version: "1.0.0",
	type: "plugin",
	title: "Lower Third Pack",
	licenseId: "MIT",
	platforms: ["after-effects"],
	files: [],
	payloadDir: "revisions/r1",
	installedAt: "2026-12-02T00:00:00Z",
};

const gatewayReady = () => {
	vi.mocked(listInstalledPackages).mockResolvedValue({ items: [] });
	vi.mocked(checkCatalogPackageUpdates).mockResolvedValue({ items: [] });
};

describe("isCatalogPackageEntry / isCatalogPackageCompatible", () => {
	it("routes community-package rows to the package pipeline regardless of type", () => {
		expect(isCatalogPackageEntry(pluginItem)).toBe(true);
		expect(isCatalogPackageEntry(presetItem)).toBe(false);
		expect(isCatalogPackageEntry({ ...pluginItem, type: undefined })).toBe(
			true,
		);
		expect(isCatalogPackageEntry({ ...pluginItem, type: "script" })).toBe(true);
		expect(isCatalogPackageEntry({ ...pluginItem, type: "footage" })).toBe(
			true,
		);
		// A community `preset`-type package still installs as a package.
		expect(
			isCatalogPackageEntry({ ...presetItem, creatorId: "creator-7" }),
		).toBe(true);
	});

	it("keeps official catalog rows on the preset download flow", () => {
		// Official Git-managed entries omit creatorId — a loose .jsx script
		// AND a legacy preset .zip alike must not hit `online.package.*`.
		const looseScript: PresetSearchItem = {
			...presetItem,
			presetId: "work-area",
			name: "Work Area from Selection",
			type: "script",
		};
		expect(isCatalogPackageEntry(looseScript)).toBe(false);
		expect(isCatalogPackageEntry({ ...presetItem, type: "plugin" })).toBe(
			false,
		);
		// An empty creatorId is not a provenance marker.
		expect(isCatalogPackageEntry({ ...pluginItem, creatorId: "" })).toBe(false);
		// Non-slug values fail closed: the wire boundary rejects them, and
		// if one ever reaches the UI it must not route to the package flow.
		for (const creatorId of [
			"Creator-1",
			"creator 1",
			"-creator",
			"creator-",
		]) {
			expect(isCatalogPackageEntry({ ...pluginItem, creatorId })).toBe(false);
		}
	});

	it("requires the after-effects host platform", () => {
		expect(isCatalogPackageCompatible(pluginItem)).toBe(true);
		expect(
			isCatalogPackageCompatible({ ...pluginItem, platforms: ["premiere"] }),
		).toBe(false);
	});
});

describe("derivePackageState", () => {
	const base = { compatible: true };

	it("derives not-installed / installed / update-available", () => {
		expect(derivePackageState(base)).toBe("not-installed");
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: {
					contentId: "lower-third-pack",
					state: "up_to_date",
					installedRevision: 1,
					installedVersion: "1.0.0",
				},
			}),
		).toBe("installed");
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: {
					contentId: "lower-third-pack",
					state: "update_available",
					installedRevision: 1,
					installedVersion: "1.0.0",
					latestRevision: 2,
				},
			}),
		).toBe("update-available");
	});

	it("surfaces incompatible / revoked / offline update states", () => {
		const update = (state: "incompatible" | "revoked" | "offline") => ({
			contentId: "lower-third-pack",
			state,
			installedRevision: 1,
			installedVersion: "1.0.0",
		});
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: update("incompatible"),
			}),
		).toBe("incompatible");
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: update("revoked"),
			}),
		).toBe("revoked");
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: update("offline"),
			}),
		).toBe("offline");
	});

	it("keeps installed when the update check errored or is absent", () => {
		expect(derivePackageState({ ...base, installed: installedRecord })).toBe(
			"installed",
		);
		expect(
			derivePackageState({
				...base,
				installed: installedRecord,
				update: {
					contentId: "lower-third-pack",
					state: "error",
					installedRevision: 1,
					installedVersion: "1.0.0",
				},
			}),
		).toBe("installed");
	});

	it("host incompatibility wins over install facts", () => {
		expect(
			derivePackageState({
				compatible: false,
				installed: installedRecord,
			}),
		).toBe("incompatible");
	});
});

describe("useCatalogPackages", () => {
	afterEach(() => cleanup());

	beforeEach(() => {
		vi.clearAllMocks();
		gatewayReady();
	});

	it("loads installed records and update statuses on mount", async () => {
		vi.mocked(listInstalledPackages).mockResolvedValue({
			items: [installedRecord],
		});
		vi.mocked(checkCatalogPackageUpdates).mockResolvedValue({
			items: [
				{
					contentId: "lower-third-pack",
					state: "update_available",
					installedRevision: 1,
					installedVersion: "1.0.0",
					latestRevision: 2,
				},
			],
		});
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => {
			expect(result.current.statusFor(pluginItem).state).toBe(
				"update-available",
			);
		});
	});

	it("reports not-installed for package rows and empty status for preset rows", async () => {
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => {
			expect(listInstalledPackages).toHaveBeenCalled();
		});
		expect(result.current.statusFor(pluginItem).state).toBe("not-installed");
		expect(result.current.statusFor(presetItem).state).toBe("not-installed");
		expect(result.current.statusFor(presetItem).busy).toBe(false);
	});

	it("install calls the package service and surfaces a success note", async () => {
		vi.mocked(installCatalogPackage).mockResolvedValue(installedRecord);
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		await act(async () => {
			await result.current.install(pluginItem);
		});
		expect(installCatalogPackage).toHaveBeenCalledWith({
			contentId: "lower-third-pack",
		});
		expect(result.current.statusFor(pluginItem).message?.tone).toBe("ok");
	});

	it("maps offline worker failures onto a fail-soft error note", async () => {
		vi.mocked(installCatalogPackage).mockRejectedValue(
			new CatalogPackageError("offline", "network unreachable"),
		);
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		await act(async () => {
			await result.current.install(pluginItem);
		});
		const status = result.current.statusFor(pluginItem);
		expect(status.message?.tone).toBe("error");
		expect(status.message?.text).toBe(
			i18n.t("online:catalog.package.failedOffline"),
		);
		expect(status.state).toBe("not-installed");
	});

	it("maps integrity failures onto the SHA-256 message", async () => {
		vi.mocked(installCatalogPackage).mockRejectedValue(
			new CatalogPackageError("integrity", "sha256 mismatch"),
		);
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		await act(async () => {
			await result.current.install(pluginItem);
		});
		expect(result.current.statusFor(pluginItem).message?.text).toBe(
			i18n.t("online:catalog.package.failedIntegrity"),
		);
	});

	it("uninstall asks for confirmation and calls the service on confirm", async () => {
		vi.mocked(uninstallCatalogPackage).mockResolvedValue({
			contentId: "lower-third-pack",
			removed: true,
		});
		function Harness() {
			const controller = useCatalogPackages();
			return (
				<div>
					<button
						type="button"
						onClick={() => void controller.uninstall(pluginItem)}
					>
						uninstall
					</button>
					{controller.confirmDialog}
				</div>
			);
		}
		render(<Harness />);
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		fireEvent.click(screen.getByRole("button", { name: /uninstall/i }));
		await screen.findByRole("alertdialog");
		fireEvent.click(screen.getByRole("button", { name: /delete/i }));
		await waitFor(() =>
			expect(uninstallCatalogPackage).toHaveBeenCalledWith("lower-third-pack"),
		);
	});

	it("uninstall does nothing when the user declines", async () => {
		function Harness() {
			const controller = useCatalogPackages();
			return (
				<div>
					<button
						type="button"
						onClick={() => void controller.uninstall(pluginItem)}
					>
						uninstall
					</button>
					{controller.confirmDialog}
				</div>
			);
		}
		render(<Harness />);
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		fireEvent.click(screen.getByRole("button", { name: /uninstall/i }));
		await screen.findByRole("alertdialog");
		fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(uninstallCatalogPackage).not.toHaveBeenCalled();
	});

	it("does not install when the host platform is incompatible", async () => {
		const { result } = renderHook(() => useCatalogPackages());
		await waitFor(() => expect(listInstalledPackages).toHaveBeenCalled());
		await act(async () => {
			await result.current.install({
				...pluginItem,
				platforms: ["premiere"],
			});
		});
		expect(installCatalogPackage).not.toHaveBeenCalled();
	});
});
