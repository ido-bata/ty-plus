import { describe, expect, it } from "vitest";
import type { CatalogSearchItemDTO } from "./runtime-gateway";

import {
	CatalogSearchMethod,
	ConnectivityCheckMethod,
	type ConnectivityState,
	type ConnectivityStatus,
	type ConnectivityStatusDTO,
	DownloadMethod,
	type DownloadRequestDTO,
	type DownloadResponseDTO,
	decideOfflinePolicy,
	mapCatalogSearchItem,
	mapCatalogSearchResult,
	mapConnectivityStatus,
	type OfflineDecision,
	type OnlineOperation,
} from "./runtime-gateway";

describe("online runtime-gateway connectivity", () => {
	it("ConnectivityCheckMethod has correct name", () => {
		expect(ConnectivityCheckMethod.name).toBe("online.connectivity.check");
	});

	it("ConnectivityStatus type is valid", () => {
		const status: ConnectivityStatus = {
			state: "online",
			label: "Ty Plus OK",
			checkedAt: "2026-08-16T00:00:00Z",
		};
		expect(status.state).toBe("online");
	});

	it("ConnectivityState includes explicit offline", () => {
		const states: readonly ConnectivityState[] = [
			"unknown",
			"online",
			"offline",
			"checking",
		];
		expect(states).toContain("offline");
	});

	it("ConnectivityStatus allows errorMessage when offline", () => {
		const status: ConnectivityStatus = {
			state: "offline",
			label: "Cloud sync failed",
			checkedAt: "2026-08-16T00:00:00Z",
			errorMessage: "network unavailable",
		};
		expect(status.errorMessage).toBe("network unavailable");
	});

	it("maps the wire connectivity DTO to the domain shape", () => {
		const dto: ConnectivityStatusDTO = {
			state: "offline",
			label: "Cloud sync failed",
			checked_at: "2026-08-16T00:00:00Z",
			error_message: "network unavailable",
		};
		const status = mapConnectivityStatus(dto);
		expect(status).toEqual({
			state: "offline",
			label: "Cloud sync failed",
			checkedAt: "2026-08-16T00:00:00Z",
			errorMessage: "network unavailable",
		});
		expect(Object.keys(status)).not.toContain("checked_at");
	});

	it("drops the wire error message when absent", () => {
		const status = mapConnectivityStatus({
			state: "online",
			label: "Ty Plus OK",
			checked_at: "2026-08-16T00:00:00Z",
		});
		expect(status.errorMessage).toBeUndefined();
	});
});

/** Minimal valid v1 wire entry used as a base for mapper fixtures. */
const WIRE_ENTRY: CatalogSearchItemDTO = {
	contentId: "p-1",
	revision: 2,
	type: "preset",
	title: "Camera Shake",
	description: "Organic handheld wobble",
	category: "effect",
	tags: ["cam", "fx"],
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [{ name: "camera-shake.zip", size: 12, sha256: "a".repeat(64) }],
	thumbnailUrl: "https://cdn.example/p1.png",
	publishedAt: "2026-12-01T00:00:00Z",
};

describe("online runtime-gateway catalog mapper", () => {
	it("CatalogSearchMethod has correct name", () => {
		expect(CatalogSearchMethod.name).toBe("online.catalog.search");
	});

	it("maps a full wire entry to the domain model", () => {
		const item = mapCatalogSearchItem(WIRE_ENTRY);

		expect(item).toEqual({
			presetId: "p-1",
			revision: 2,
			name: "Camera Shake",
			type: "preset",
			description: "Organic handheld wobble",
			category: "effect",
			tag: ["cam", "fx"],
			platforms: ["after-effects"],
			author: { name: "ty-plus" },
			license: { id: "MIT" },
			thumbnailUrl: "https://cdn.example/p1.png",
			publishedAt: "2026-12-01T00:00:00Z",
		});
		// Wire DTO keys must never leak into the domain shape.
		expect(Object.keys(item)).not.toContain("contentId");
		expect(Object.keys(item)).not.toContain("files");
	});

	it("carries creatorId only when the wire entry declares it", () => {
		const community = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "lower-third-pack",
			type: "plugin",
			creatorId: "creator-42",
		});
		expect(community.creatorId).toBe("creator-42");

		// Official entries omit creatorId — including a legacy preset .zip,
		// which must NOT be mistaken for an ADR-0009 package archive.
		const officialZip = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "vintage-film-look",
			files: [
				{
					name: "vintage-film-look.zip",
					size: 4096,
					sha256: "b".repeat(64),
				},
			],
		});
		expect(officialZip.creatorId).toBeUndefined();

		const loose = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "work-area",
			type: "script",
			files: [
				{
					name: "fit-selection.jsx",
					size: 2541,
					sha256: "c".repeat(64),
				},
			],
		});
		expect(loose.creatorId).toBeUndefined();
	});

	it("drops empty tags instead of emitting an empty array", () => {
		const item = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "p-2",
			title: "Minimal",
			tags: [],
		});
		expect(item.tag).toBeUndefined();
	});

	it("maps a sparse wire row without optional fields", () => {
		const item = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "p-3",
			title: "Bare",
			description: undefined,
			category: undefined,
			tags: undefined,
			thumbnailUrl: undefined,
			files: [{ name: "bare.jsx", size: 10, sha256: "d".repeat(64) }],
		});
		expect(item).toEqual({
			presetId: "p-3",
			revision: WIRE_ENTRY.revision,
			name: "Bare",
			type: "preset",
			platforms: WIRE_ENTRY.platforms,
			author: WIRE_ENTRY.author,
			license: WIRE_ENTRY.license,
			publishedAt: WIRE_ENTRY.publishedAt,
		});
	});

	it("maps package content types and compatibility bounds", () => {
		const item = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "lower-third-pack",
			type: "plugin",
			compatibility: { minAppVersion: "23.0", maxAppVersion: "26.9" },
		});
		expect(item.type).toBe("plugin");
		expect(item.compatibility).toEqual({
			minAppVersion: "23.0",
			maxAppVersion: "26.9",
		});
	});

	it("drops unknown content types and empty compatibility", () => {
		const item = mapCatalogSearchItem({
			...WIRE_ENTRY,
			contentId: "odd",
			type: "hologram",
			compatibility: {},
		});
		expect(item.type).toBeUndefined();
		expect(item.compatibility).toBeUndefined();
	});

	it("maps a full result preserving item order", () => {
		const result = mapCatalogSearchResult({
			items: [
				{ ...WIRE_ENTRY, contentId: "a", title: "Alpha" },
				{ ...WIRE_ENTRY, contentId: "b", title: "Beta" },
			],
			total: 2,
			limit: 50,
			offset: 0,
		});
		expect(result.items.map((row) => row.presetId)).toEqual(["a", "b"]);
	});
});

describe("online runtime-gateway offline policy", () => {
	const operations: readonly OnlineOperation[] = [
		"connectivity-check",
		"catalog-search",
		"download",
		"search-cache",
	];

	it("OnlineOperation and OfflineDecision cover the Rust enum values", () => {
		const ops: readonly OnlineOperation[] = [
			"connectivity-check",
			"catalog-search",
			"download",
			"search-cache",
		];
		const decisions: readonly OfflineDecision[] = [
			"proceed",
			"cache-only",
			"fail-offline",
		];
		expect(ops).toEqual(operations);
		expect(decisions).toContain("proceed");
		expect(decisions).toContain("cache-only");
		expect(decisions).toContain("fail-offline");
	});

	it("every operation proceeds when online", () => {
		for (const operation of operations) {
			expect(decideOfflinePolicy("online", operation)).toBe("proceed");
		}
	});

	it("every operation proceeds while checking or unknown", () => {
		for (const state of ["checking", "unknown"] as const) {
			for (const operation of operations) {
				expect(decideOfflinePolicy(state, operation)).toBe("proceed");
			}
		}
	});

	it("offline keeps connectivity check and search cache local", () => {
		expect(decideOfflinePolicy("offline", "connectivity-check")).toBe(
			"proceed",
		);
		expect(decideOfflinePolicy("offline", "search-cache")).toBe("proceed");
	});

	it("offline degrades catalog search to cache-only", () => {
		expect(decideOfflinePolicy("offline", "catalog-search")).toBe("cache-only");
	});

	it("offline blocks download explicitly", () => {
		expect(decideOfflinePolicy("offline", "download")).toBe("fail-offline");
	});
});

describe("online runtime-gateway download", () => {
	it("DownloadMethod has correct name", () => {
		expect(DownloadMethod.name).toBe("online.download");
	});

	it("DownloadRequestDTO carries preset id, destination, and record", () => {
		const request: DownloadRequestDTO = {
			preset_id: "cloud-id",
			destination: "/presets/ty-plus/downloads/Easing.ffx",
			record: {
				id: "local-id",
				type: "preset",
				title: "Easing Pack",
				file_path: "/presets/ty-plus/downloads/Easing.ffx",
				category: "preset",
				source_catalog_id: "cloud-id",
			},
		};
		expect(request.record.source_catalog_id).toBe("cloud-id");
	});

	it("DownloadResponseDTO matches the runtime receipt", () => {
		const receipt: DownloadResponseDTO = {
			bytes_written: 4096,
			sha256: "a".repeat(64),
			final_url: "https://media.example.com/Easing.ffx?token=abc",
			destination: "/presets/ty-plus/downloads/Easing.ffx",
		};
		expect(receipt.sha256).toHaveLength(64);
		expect(receipt.bytes_written).toBe(4096);
	});
});
