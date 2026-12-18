import { i18n } from "@/management/i18n/index";
import type {
	CloudGateway,
	NotificationSummary,
	PresetDownloadRequest,
	PresetDownloadResult,
	PresetSearchParams,
	TyPlusHealthResponse,
} from "@/management/online/contract";
import { resolveBundledPublicLink } from "@/management/online/public-link/bundled";
import {
	CatalogSearchMethod,
	type CatalogSearchRequestDTO,
	ConnectivityCheckMethod,
	DownloadMethod,
	type DownloadRequestDTO,
	mapCatalogSearchResult,
	mapConnectivityStatus,
	mapInstalledPackageRecord,
	mapPackageStatusItem,
	type OnlinePackageCheckUpdatesRequestDTO,
	type OnlinePackageInstallRequestDTO,
	type OnlinePackageUninstallRequestDTO,
	type OnlineRuntimeGatewayPort,
	PackageCheckUpdatesMethod,
	PackageInstallMethod,
	PackageListMethod,
	PackageUninstallMethod,
	type PresetRecordDTO,
} from "@/management/online/runtime-gateway";
import type { Preset } from "@/management/preset/contract";

/**
 * NET-010 cloud gateway: the catalog transport, connectivity check, and
 * preset install all go through the Rust runtime over IPC. There is no
 * `fetch` anywhere in this module — a network-capable gateway is only ever
 * constructed from a runtime port. The fixture gateway exists so the product
 * stays functional with no runtime (the documented no-network fallback).
 *
 * R0 dormancy (Issue #82): the shipped worker binary is built without
 * `TY_PLUS_WORKER_SUPABASE_*`, so every remote method fails closed offline.
 * Surfaces that would otherwise present fixture payloads as real data are
 * therefore not implemented here:
 *
 * - `listNotifications` / `getNotificationBlocks` are absent, so the
 *   notification center falls through to the official static feed
 *   (`ty-plus.notification-feed/1`, docs/architecture/feeds.md) instead of
 *   showing fabricated "Update available" / "Maintenance notice" rows.
 * - `getPublicLink` resolves only build-time bundled links (the repo-hosted
 *   user guide). There is no backend to refresh them from.
 */

export const FALLBACK_RECORDS: Preset[] = [];

const fallbackNotifications = (): NotificationSummary[] => [
	{
		notificationId: "msg-1",
		name: i18n.t("online:notification.fixture.welcomeName"),
		summary: i18n.t("online:notification.fixture.welcomeSummary"),
		category: "info",
		publishedAt: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
	},
	{
		notificationId: "msg-2",
		name: i18n.t("online:notification.fixture.updateName"),
		summary: i18n.t("online:notification.fixture.updateSummary"),
		category: "update",
		publishedAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
	},
	{
		notificationId: "msg-3",
		name: i18n.t("online:notification.fixture.maintenanceName"),
		summary: i18n.t("online:notification.fixture.maintenanceSummary"),
		category: "warn",
		publishedAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
	},
];

const toCatalogSearchRequest = (
	params: PresetSearchParams,
): CatalogSearchRequestDTO => ({
	...(params.q !== undefined && params.q !== "" ? { q: params.q } : {}),
	...(params.category ? { category: params.category } : {}),
	...(params.tag ? { tag: params.tag } : {}),
	...(params.platform ? { platform: params.platform } : {}),
	...(params.limit !== undefined ? { limit: params.limit } : {}),
	...(params.offset !== undefined ? { offset: params.offset } : {}),
});

const toPresetRecordDto = (
	request: PresetDownloadRequest,
): PresetRecordDTO => ({
	id: request.record.id,
	type: request.record.type,
	title: request.record.title,
	file_path: request.record.filePath,
	...(request.record.description !== undefined
		? { description: request.record.description }
		: {}),
	...(request.record.category !== undefined
		? { category: request.record.category }
		: {}),
	source_catalog_id: request.record.sourceCatalogId,
});

const toDownloadRequest = (
	request: PresetDownloadRequest,
): DownloadRequestDTO => ({
	preset_id: request.presetId,
	destination: request.destination,
	record: toPresetRecordDto(request),
});

/**
 * Network-free cloud gateway used when no runtime port has been initialized.
 * Search returns an empty catalog, notifications return the documented
 * offline-mock payload, public links resolve to the same build-time bundled
 * URLs as the runtime gateway, and preset install is unavailable (there is
 * no transport).
 */
export const createFixtureCloudGateway = (): CloudGateway => ({
	provider: "supabase",
	isFixture: true,
	getMediaBaseUrl() {
		return undefined;
	},
	async healthCheck(): Promise<TyPlusHealthResponse> {
		return { ok: true };
	},
	async searchPresets() {
		return { items: [] };
	},
	async listNotifications() {
		return [...fallbackNotifications()];
	},
	async getNotificationBlocks() {
		return [];
	},
	async getPublicLink(key) {
		return resolveBundledPublicLink(key);
	},
	async resolvePreset(presetId) {
		throw new Error(
			i18n.t("online:errors.unknownPreset", {
				id: presetId,
				defaultValue: "Unknown preset: {{id}}",
			}),
		);
	},
});

/**
 * Runtime-backed cloud gateway. Catalog search, connectivity health, and
 * preset install are dispatched to the Rust runtime. Notifications are
 * intentionally absent (see the module header): the notification center
 * falls back to the official static feed, which is the R0 source of truth.
 * Public links resolve to build-time bundled URLs only.
 */
export const createRuntimeCloudGateway = (
	port: OnlineRuntimeGatewayPort,
): CloudGateway => ({
	provider: "supabase",
	getMediaBaseUrl() {
		return undefined;
	},
	async healthCheck(): Promise<TyPlusHealthResponse> {
		const status = mapConnectivityStatus(
			await port.request(ConnectivityCheckMethod, undefined),
		);
		return { ok: status.state === "online" };
	},
	async searchPresets(params) {
		return mapCatalogSearchResult(
			await port.request(CatalogSearchMethod, toCatalogSearchRequest(params)),
		);
	},
	async downloadPreset(request): Promise<PresetDownloadResult> {
		const response = await port.request(
			DownloadMethod,
			toDownloadRequest(request),
		);
		return {
			bytesWritten: response.bytes_written,
			sha256: response.sha256,
			finalUrl: response.final_url,
			destination: response.destination,
		};
	},
	async installPackage(request) {
		const response = await port.request(PackageInstallMethod, {
			contentId: request.contentId,
			...(request.appVersion !== undefined
				? { appVersion: request.appVersion }
				: {}),
		} satisfies OnlinePackageInstallRequestDTO);
		return mapInstalledPackageRecord(response);
	},
	async listPackages() {
		const response = await port.request(PackageListMethod, {});
		return { items: response.items.map(mapInstalledPackageRecord) };
	},
	async checkPackageUpdates(appVersion) {
		const response = await port.request(PackageCheckUpdatesMethod, {
			...(appVersion !== undefined ? { appVersion } : {}),
		} satisfies OnlinePackageCheckUpdatesRequestDTO);
		return { items: response.items.map(mapPackageStatusItem) };
	},
	async uninstallPackage(contentId) {
		return port.request(PackageUninstallMethod, {
			contentId,
		} satisfies OnlinePackageUninstallRequestDTO);
	},
	async getPublicLink(key) {
		return resolveBundledPublicLink(key);
	},
	async resolvePreset(presetId) {
		// // i18n-exempt: internal diagnostic — not rendered as UI copy
		throw new Error(
			// i18n-exempt: internal diagnostic — not rendered as UI copy
			`Runtime gateway cannot resolve preset details: ${presetId}`,
		);
	},
});
