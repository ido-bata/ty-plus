import { describe, expect, it, vi } from "vitest";

import type {
	PresetDownloadRequest,
	PresetDownloadResult,
} from "@/management/online/contract";
import {
	CatalogSearchMethod,
	type CatalogSearchResultDTO,
	ConnectivityCheckMethod,
	type ConnectivityStatusDTO,
	DownloadMethod,
	type DownloadResponseDTO,
	type OnlineRuntimeGatewayPort,
	PackageCheckUpdatesMethod,
	PackageInstallMethod,
	PackageListMethod,
	PackageUninstallMethod,
} from "@/management/online/runtime-gateway";

import {
	createFixtureCloudGateway,
	createRuntimeCloudGateway,
} from "./cloudGateway";

const fakePort = (
	request: ReturnType<typeof vi.fn>,
): OnlineRuntimeGatewayPort =>
	({ request }) as unknown as OnlineRuntimeGatewayPort;

describe("createFixtureCloudGateway", () => {
	it("reports provider supabase and an ok health check", async () => {
		const gateway = createFixtureCloudGateway();
		expect(gateway.provider).toBe("supabase");
		await expect(gateway.healthCheck?.()).resolves.toEqual({ ok: true });
	});

	it("returns an empty catalog for search", async () => {
		const gateway = createFixtureCloudGateway();
		await expect(gateway.searchPresets?.({ q: "x" })).resolves.toEqual({
			items: [],
		});
	});

	it("serves fixture notifications and empty blocks", async () => {
		const gateway = createFixtureCloudGateway();
		const notifications = await gateway.listNotifications?.();
		expect(notifications?.length).toBeGreaterThan(0);
		expect(notifications?.[0]?.notificationId).toBe("msg-1");
		await expect(gateway.getNotificationBlocks?.("msg-1")).resolves.toEqual([]);
	});

	it("the fixture notification set is the documented offline-mock payload (no misleading 'archive mock parity' copy)", async () => {
		// Regression guard: a copy change to FALLBACK_NOTIFICATIONS that re-introduces
		// the misleading "archive mock parity" string would let the user confuse the
		// fixture gateway's offline-mock copy with a real online notification.
		const gateway = createFixtureCloudGateway();
		const notifications = await gateway.listNotifications?.();
		expect(notifications?.map((n) => n.notificationId)).toEqual([
			"msg-1",
			"msg-2",
			"msg-3",
		]);
		expect(notifications?.[0]?.summary).not.toMatch(/archive mock parity/);
		expect(notifications?.[0]?.summary).not.toMatch(/archive mock/i);
	});

	it("resolves the user-manual public link and rejects unknown keys", async () => {
		const gateway = createFixtureCloudGateway();
		const link = await gateway.getPublicLink?.("user-manual");
		expect(link?.url).toBe(
			"https://github.com/ido-bata/ty-plus/blob/main/docs/user-guide/index.md",
		);
		await expect(gateway.getPublicLink?.("unknown")).rejects.toThrow(
			/Unknown public link/,
		);
	});

	it("cannot resolve preset details and exposes no runtime download", async () => {
		const gateway = createFixtureCloudGateway();
		await expect(gateway.resolvePreset("p1")).rejects.toThrow(/Unknown preset/);
		expect(gateway.downloadPreset).toBeUndefined();
	});
});

describe("createRuntimeCloudGateway", () => {
	const downloadRequest: PresetDownloadRequest = {
		presetId: "preset.cloud.example",
		destination: "downloads/My Preset.ffx",
	};

	it("reports provider supabase", () => {
		const gateway = createRuntimeCloudGateway(fakePort(vi.fn()));
		expect(gateway.provider).toBe("supabase");
	});

	it("maps health check to the runtime connectivity state", async () => {
		const request = vi
			.fn()
			.mockResolvedValueOnce({
				state: "online",
				label: "Online",
				checked_at: "2026-01-01T00:00:00.000Z",
			} as ConnectivityStatusDTO)
			.mockResolvedValueOnce({
				state: "offline",
				label: "Offline",
				checked_at: "2026-01-01T00:00:00.000Z",
				error_message: "no network",
			} as ConnectivityStatusDTO);
		const gateway = createRuntimeCloudGateway(fakePort(request));
		await expect(gateway.healthCheck?.()).resolves.toEqual({ ok: true });
		await expect(gateway.healthCheck?.()).resolves.toEqual({ ok: false });
		expect(request).toHaveBeenNthCalledWith(
			1,
			ConnectivityCheckMethod,
			undefined,
		);
		expect(request).toHaveBeenNthCalledWith(
			2,
			ConnectivityCheckMethod,
			undefined,
		);
	});

	it("maps search params to the wire DTO and maps the response back", async () => {
		const request = vi.fn().mockResolvedValue({
			items: [
				{
					contentId: "preset.cloud.example",
					revision: 1,
					title: "My Preset",
					category: "preset",
					tags: ["ffx"],
				},
			],
			total: 1,
			limit: 50,
			offset: 0,
		} as unknown as CatalogSearchResultDTO);
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.searchPresets?.({ q: "My", limit: 10 });
		expect(request).toHaveBeenCalledWith(
			CatalogSearchMethod,
			expect.objectContaining({ q: "My", limit: 10 }),
		);
		expect(result).toEqual({
			items: [
				expect.objectContaining({
					presetId: "preset.cloud.example",
					name: "My Preset",
					category: "preset",
					tag: ["ffx"],
				}),
			],
		});
	});

	it("maps a download request to the wire DTO and the response back", async () => {
		const request = vi.fn().mockResolvedValue({
			bytes_written: 64,
			sha256: "0".repeat(64),
			final_url: "https://cdn.example.com/presets/MyPreset.ffx",
			destination: downloadRequest.destination,
		} as DownloadResponseDTO);
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.downloadPreset?.(downloadRequest);
		expect(request).toHaveBeenCalledWith(DownloadMethod, {
			presetId: downloadRequest.presetId,
			destination: downloadRequest.destination,
		});
		expect(result).toEqual<PresetDownloadResult>({
			bytesWritten: 64,
			sha256: "0".repeat(64),
			finalUrl: "https://cdn.example.com/presets/MyPreset.ffx",
			destination: downloadRequest.destination,
		});
	});

	it("forwards the complete selected asset identity to the worker", async () => {
		const expected = {
			revision: 2,
			fileName: "preset.ffx",
			sizeBytes: 64,
			sha256: "0".repeat(64),
		};
		const selection = {
			presetId: "preset",
			destination: "downloads/preset-r2/preset.ffx",
			expected,
		};
		const request = vi.fn().mockResolvedValue({
			bytes_written: expected.sizeBytes,
			sha256: expected.sha256,
			final_url: "https://cdn.example.com/presets/preset.ffx",
			destination: selection.destination,
		} as DownloadResponseDTO);
		const gateway = createRuntimeCloudGateway(fakePort(request));
		await gateway.downloadPreset?.(selection);
		expect(request).toHaveBeenCalledExactlyOnceWith(DownloadMethod, selection);
	});

	it("exposes no fixture notifications so the static feed stays authoritative", async () => {
		// Issue #82: the runtime gateway must not return FALLBACK_NOTIFICATIONS
		// — the notification center prefers gateway.listNotifications over the
		// official static feed, so a fixture payload here would masquerade as
		// real notifications in R0.
		const gateway = createRuntimeCloudGateway(fakePort(vi.fn()));
		expect(gateway.listNotifications).toBeUndefined();
		expect(gateway.getNotificationBlocks).toBeUndefined();
	});

	it("resolves the bundled user-manual link and rejects detail resolution", async () => {
		const gateway = createRuntimeCloudGateway(fakePort(vi.fn()));
		const link = await gateway.getPublicLink?.("user-manual");
		expect(link?.url).toBe(
			"https://github.com/ido-bata/ty-plus/blob/main/docs/user-guide/index.md",
		);
		await expect(gateway.resolvePreset("p1")).rejects.toThrow(
			/Runtime gateway cannot resolve preset details/,
		);
	});
});

describe("createRuntimeCloudGateway catalog packages", () => {
	const recordDTO = {
		contentId: "pkg.effect.example",
		revision: 3,
		version: "1.2.0",
		type: "preset",
		title: "Example Pack",
		licenseId: "MIT",
		platforms: ["after-effects"],
		files: [{ path: "preset.ffx", size: 10, sha256: "ab".repeat(32) }],
		payloadDir: "revisions/r3",
		installedAt: "2026-01-01T00:00:00.000Z",
	};

	it("installs a package and maps the wire record to the domain shape", async () => {
		const request = vi.fn().mockResolvedValue(recordDTO);
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.installPackage?.({
			contentId: "pkg.effect.example",
			appVersion: "25.0",
		});
		expect(request).toHaveBeenCalledWith(PackageInstallMethod, {
			contentId: "pkg.effect.example",
			appVersion: "25.0",
		});
		expect(result).toEqual(
			expect.objectContaining({
				contentId: "pkg.effect.example",
				revision: 3,
				version: "1.2.0",
				type: "preset",
				licenseId: "MIT",
				payloadDir: "revisions/r3",
			}),
		);
	});

	it("lists installed packages and maps each record", async () => {
		const request = vi.fn().mockResolvedValue({ items: [recordDTO] });
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.listPackages?.();
		expect(request).toHaveBeenCalledWith(PackageListMethod, {});
		expect(result?.items).toHaveLength(1);
		expect(result?.items[0]?.contentId).toBe("pkg.effect.example");
	});

	it("checks updates and maps status items", async () => {
		const request = vi.fn().mockResolvedValue({
			items: [
				{
					contentId: "pkg.effect.example",
					state: "update_available",
					installedRevision: 3,
					installedVersion: "1.2.0",
					latestRevision: 4,
				},
			],
		});
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.checkPackageUpdates?.("25.0");
		expect(request).toHaveBeenCalledWith(PackageCheckUpdatesMethod, {
			appVersion: "25.0",
		});
		expect(result?.items[0]).toEqual({
			contentId: "pkg.effect.example",
			state: "update_available",
			installedRevision: 3,
			installedVersion: "1.2.0",
			latestRevision: 4,
		});
	});

	it("uninstalls a package by content id", async () => {
		const request = vi
			.fn()
			.mockResolvedValue({ contentId: "pkg.effect.example", removed: true });
		const gateway = createRuntimeCloudGateway(fakePort(request));
		const result = await gateway.uninstallPackage?.("pkg.effect.example");
		expect(request).toHaveBeenCalledWith(PackageUninstallMethod, {
			contentId: "pkg.effect.example",
		});
		expect(result).toEqual({
			contentId: "pkg.effect.example",
			removed: true,
		});
	});

	it("leaves package methods absent on the fixture gateway", () => {
		const gateway = createFixtureCloudGateway();
		expect(gateway.installPackage).toBeUndefined();
		expect(gateway.listPackages).toBeUndefined();
		expect(gateway.checkPackageUpdates).toBeUndefined();
		expect(gateway.uninstallPackage).toBeUndefined();
	});
});
