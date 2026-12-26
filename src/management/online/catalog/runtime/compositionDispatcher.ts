import type { OperationWorkerComposition } from "@/management/ipc/operation-worker/runtime/composition";
import type { RuntimeRequestDispatcher } from "@/management/ipc/request/method";
import {
	CatalogSearchMethod,
	type CatalogSearchRequestDTO,
	ConnectivityCheckMethod,
	DownloadMethod,
	type DownloadRequestDTO,
	type OnlinePackageCheckUpdatesRequestDTO,
	type OnlinePackageInstallRequestDTO,
	type OnlinePackageListRequestDTO,
	type OnlinePackageUninstallRequestDTO,
	PackageCheckUpdatesMethod,
	PackageInstallMethod,
	PackageListMethod,
	PackageUninstallMethod,
} from "@/management/online/runtime-gateway";

/**
 * Adapter that bridges an unscoped `RuntimeRequestDispatcher.request(method, payload)`
 * to the `OperationWorkerComposition` surface.
 *
 * `bindOnlineRuntimeGatewayPort(dispatcher)` narrows the dispatcher to an
 * `OnlineRuntimeGatewayPort`, which `createRuntimeCloudGateway(port)`
 * consumes. This adapter is the seam between the two — it forwards the
 * online methods (connectivity, catalog search, download, and the ADR-0009
 * `online.package.*` install/list/check-updates/uninstall operations) to
 * the matching composition method and propagates every other method as an
 * explicit `unsupported online method` error so the runtime cannot
 * silently no-op a request.
 */
export const createCompositionRuntimeDispatcher = (
	composition: OperationWorkerComposition,
): RuntimeRequestDispatcher => {
	const dispatcher = {
		async request(
			method:
				| typeof ConnectivityCheckMethod
				| typeof CatalogSearchMethod
				| typeof DownloadMethod
				| typeof PackageInstallMethod
				| typeof PackageListMethod
				| typeof PackageCheckUpdatesMethod
				| typeof PackageUninstallMethod,
			payload: unknown,
		): Promise<unknown> {
			switch (method) {
				case ConnectivityCheckMethod:
					return composition.checkConnectivity(undefined);
				case CatalogSearchMethod:
					return composition.lookupCatalog(payload as CatalogSearchRequestDTO);
				case DownloadMethod:
					return composition.downloadPreset(payload as DownloadRequestDTO);
				case PackageInstallMethod:
					return composition.installPackage(
						payload as OnlinePackageInstallRequestDTO,
					);
				case PackageListMethod:
					return composition.listPackages(
						payload as OnlinePackageListRequestDTO,
					);
				case PackageCheckUpdatesMethod:
					return composition.checkPackageUpdates(
						payload as OnlinePackageCheckUpdatesRequestDTO,
					);
				case PackageUninstallMethod:
					return composition.uninstallPackage(
						payload as OnlinePackageUninstallRequestDTO,
					);
				default:
					// i18n-exempt: internal diagnostic — not rendered as UI copy
					throw new Error(
						`unsupported online method: ${String(method.name ?? method)}`,
					);
			}
		},
	};
	return dispatcher as unknown as RuntimeRequestDispatcher;
};
