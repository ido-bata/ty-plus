import { OperationWorkerError } from "@/management/ipc/operation-worker/runner/executor";
import { sanitizeOnlineErrorMessage } from "@/management/online/catalog/sanitize-error";
import {
	CatalogPackageError,
	type InstalledPackage,
	type PackageInstallRequest,
	type PackageOperationFailure,
	type PackageUpdateStatus,
} from "@/management/online/contract";
import { getDataServices } from "@/management/workspace/core/services";

/**
 * ADR-0009 catalog package service: install / list / update-check /
 * uninstall for public-catalog packages. All transport and verification
 * happens inside the Rust runtime (`online.package.*`); this module only
 * adapts gateway results and maps stable worker error codes onto the
 * explicit failure kinds the UI must distinguish (offline, revoked/404,
 * incompatible, integrity, unsafe archive).
 */

const messageOf = (error: unknown): string =>
	sanitizeOnlineErrorMessage(
		error instanceof Error ? error.message : String(error),
	);

/**
 * Map a stable worker error code onto a catalog-package failure kind.
 * Codes mirror `package_error_wire` in the operation worker; unknown codes
 * degrade to `unavailable` so callers still get a typed error.
 */
export const packageErrorKind = (code: string): PackageOperationFailure => {
	switch (code) {
		case "network_unavailable":
		case "timeout":
			return "offline";
		case "not_found":
			return "not-found";
		case "incompatible_protocol":
			return "incompatible";
		case "integrity_mismatch":
			return "integrity";
		case "invalid_package":
			return "invalid-package";
		case "path_outside_allowed_scope":
			return "unsafe-archive";
		case "remote_rejected":
			return "remote";
		case "permission_denied":
		case "storage_corrupt":
			return "storage";
		case "cancelled":
			return "cancelled";
		default:
			return "unavailable";
	}
};

const toPackageError = (error: unknown): CatalogPackageError => {
	if (error instanceof CatalogPackageError) return error;
	if (error instanceof OperationWorkerError) {
		const kind = packageErrorKind(error.code);
		return new CatalogPackageError(
			kind,
			messageOf(error),
			kind === "offline" || kind === "remote",
		);
	}
	return new CatalogPackageError("unavailable", messageOf(error));
};

const requireGateway = () => {
	const { gateway } = getDataServices();
	return gateway;
};

/**
 * Install a public-catalog package. Throws `CatalogPackageError` with an
 * explicit `kind` on offline / revoked / incompatible / integrity /
 * unsafe-archive / remote / storage failures.
 */
export const installCatalogPackage = async (
	request: PackageInstallRequest,
): Promise<InstalledPackage> => {
	const gateway = requireGateway();
	if (!gateway.installPackage) {
		throw new CatalogPackageError(
			"unavailable",
			"catalog package install is unavailable",
		);
	}
	try {
		return await gateway.installPackage(request);
	} catch (error) {
		throw toPackageError(error);
	}
};

/** List locally installed catalog packages (local-only, offline-safe). */
export const listInstalledPackages = async (): Promise<{
	items: InstalledPackage[];
}> => {
	const gateway = requireGateway();
	if (!gateway.listPackages) {
		return { items: [] };
	}
	try {
		return await gateway.listPackages();
	} catch (error) {
		throw toPackageError(error);
	}
};

/**
 * Check installed packages for catalog updates. When the remote boundary
 * is unconfigured the runtime reports every item `state: "offline"`.
 */
export const checkCatalogPackageUpdates = async (
	appVersion?: string,
): Promise<{ items: PackageUpdateStatus[] }> => {
	const gateway = requireGateway();
	if (!gateway.checkPackageUpdates) {
		return { items: [] };
	}
	try {
		return await gateway.checkPackageUpdates(appVersion);
	} catch (error) {
		throw toPackageError(error);
	}
};

/** Uninstall a catalog package (local-only, offline-safe). */
export const uninstallCatalogPackage = async (
	contentId: string,
): Promise<{ contentId: string; removed: boolean }> => {
	const gateway = requireGateway();
	if (!gateway.uninstallPackage) {
		throw new CatalogPackageError(
			"unavailable",
			"catalog package uninstall is unavailable",
		);
	}
	try {
		return await gateway.uninstallPackage(contentId);
	} catch (error) {
		throw toPackageError(error);
	}
};
