import { beforeEach, describe, expect, it, vi } from "vitest";
import { OperationWorkerError } from "@/management/ipc/operation-worker/runner/executor";
import { CatalogPackageError } from "@/management/online/contract";
import { getDataServices } from "@/management/workspace/core/services";
import {
	checkCatalogPackageUpdates,
	installCatalogPackage,
	listInstalledPackages,
	packageErrorKind,
	uninstallCatalogPackage,
} from "./packages";

vi.mock("@/management/workspace/core/services", () => ({
	getDataServices: vi.fn(),
}));

const gatewayWith = (overrides: Record<string, unknown>) => {
	vi.mocked(getDataServices).mockReturnValue({
		gateway: { provider: "supabase", ...overrides },
	} as never);
};

describe("packageErrorKind", () => {
	it("maps stable worker codes onto explicit failure kinds", () => {
		expect(packageErrorKind("network_unavailable")).toBe("offline");
		expect(packageErrorKind("timeout")).toBe("offline");
		expect(packageErrorKind("not_found")).toBe("not-found");
		expect(packageErrorKind("incompatible_protocol")).toBe("incompatible");
		expect(packageErrorKind("integrity_mismatch")).toBe("integrity");
		expect(packageErrorKind("invalid_package")).toBe("invalid-package");
		expect(packageErrorKind("path_outside_allowed_scope")).toBe(
			"unsafe-archive",
		);
		expect(packageErrorKind("remote_rejected")).toBe("remote");
		expect(packageErrorKind("permission_denied")).toBe("storage");
		expect(packageErrorKind("cancelled")).toBe("cancelled");
		expect(packageErrorKind("internal_error")).toBe("unavailable");
	});
});

describe("installCatalogPackage", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returns the installed package record from the gateway", async () => {
		const record = { contentId: "pkg-1", revision: 2, version: "1.0.0" };
		gatewayWith({ installPackage: vi.fn().mockResolvedValue(record) });
		await expect(
			installCatalogPackage({ contentId: "pkg-1" }),
		).resolves.toEqual(record);
	});

	it("maps worker error codes onto CatalogPackageError kinds", async () => {
		gatewayWith({
			installPackage: vi
				.fn()
				.mockRejectedValue(
					new OperationWorkerError("network_unavailable", "offline"),
				),
		});
		const error = await installCatalogPackage({ contentId: "pkg-1" }).catch(
			(e) => e,
		);
		expect(error).toBeInstanceOf(CatalogPackageError);
		expect(error.kind).toBe("offline");
		expect(error.retryable).toBe(true);
	});

	it("maps a revoked (404) install onto not-found", async () => {
		gatewayWith({
			installPackage: vi
				.fn()
				.mockRejectedValue(new OperationWorkerError("not_found", "gone")),
		});
		const error = await installCatalogPackage({ contentId: "pkg-1" }).catch(
			(e) => e,
		);
		expect(error).toBeInstanceOf(CatalogPackageError);
		expect(error.kind).toBe("not-found");
		expect(error.retryable).toBe(false);
	});

	it("maps incompatible and integrity failures explicitly", async () => {
		gatewayWith({
			installPackage: vi
				.fn()
				.mockRejectedValueOnce(
					new OperationWorkerError("incompatible_protocol", "no"),
				)
				.mockRejectedValueOnce(
					new OperationWorkerError("integrity_mismatch", "bad sha"),
				),
		});
		const incompatible = await installCatalogPackage({
			contentId: "pkg-1",
		}).catch((e) => e);
		expect(incompatible.kind).toBe("incompatible");
		const integrity = await installCatalogPackage({
			contentId: "pkg-1",
		}).catch((e) => e);
		expect(integrity.kind).toBe("integrity");
	});

	it("maps a non-package asset onto invalid-package, not remote", async () => {
		gatewayWith({
			installPackage: vi
				.fn()
				.mockRejectedValue(
					new OperationWorkerError("invalid_package", "not a zip"),
				),
		});
		const error = await installCatalogPackage({ contentId: "pkg-1" }).catch(
			(e) => e,
		);
		expect(error).toBeInstanceOf(CatalogPackageError);
		expect(error.kind).toBe("invalid-package");
		expect(error.retryable).toBe(false);
	});

	it("throws unavailable when the gateway lacks package install", async () => {
		gatewayWith({});
		const error = await installCatalogPackage({ contentId: "pkg-1" }).catch(
			(e) => e,
		);
		expect(error).toBeInstanceOf(CatalogPackageError);
		expect(error.kind).toBe("unavailable");
	});
});

describe("listInstalledPackages / checkCatalogPackageUpdates / uninstallCatalogPackage", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returns empty lists when the gateway has no package methods", async () => {
		gatewayWith({});
		await expect(listInstalledPackages()).resolves.toEqual({ items: [] });
		await expect(checkCatalogPackageUpdates()).resolves.toEqual({
			items: [],
		});
	});

	it("delegates list and update-check to the gateway", async () => {
		const listPackages = vi
			.fn()
			.mockResolvedValue({ items: [{ contentId: "pkg-1" }] });
		const checkPackageUpdates = vi.fn().mockResolvedValue({
			items: [
				{
					contentId: "pkg-1",
					state: "update_available",
					installedRevision: 1,
					installedVersion: "1.0.0",
					latestRevision: 2,
				},
			],
		});
		gatewayWith({ listPackages, checkPackageUpdates });
		await expect(listInstalledPackages()).resolves.toEqual({
			items: [{ contentId: "pkg-1" }],
		});
		await expect(checkCatalogPackageUpdates("25.0")).resolves.toEqual({
			items: [
				expect.objectContaining({
					contentId: "pkg-1",
					state: "update_available",
				}),
			],
		});
		expect(checkPackageUpdates).toHaveBeenCalledWith("25.0");
	});

	it("uninstalls via the gateway and maps failures", async () => {
		const uninstallPackage = vi
			.fn()
			.mockResolvedValue({ contentId: "pkg-1", removed: true });
		gatewayWith({ uninstallPackage });
		await expect(uninstallCatalogPackage("pkg-1")).resolves.toEqual({
			contentId: "pkg-1",
			removed: true,
		});

		uninstallPackage.mockRejectedValue(
			new OperationWorkerError("internal_error", "boom"),
		);
		const error = await uninstallCatalogPackage("pkg-1").catch((e) => e);
		expect(error).toBeInstanceOf(CatalogPackageError);
		expect(error.kind).toBe("unavailable");
	});
});
