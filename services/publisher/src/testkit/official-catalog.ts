import type {
	AssetObject,
	CatalogEntry,
	CatalogSearchQuery,
	CatalogSearchResult,
} from "@ty-plus/catalog";
import {
	compareEntries,
	entryMatches,
} from "@ty-plus/catalog/adapters/catalog-repository";
import type { OfficialCatalogUpstream } from "../official/catalog";

/**
 * In-memory {@link OfficialCatalogUpstream} for tests: stands in for the
 * official Git-managed catalog plane (Issue #1023) with the same port
 * shape the remote HTTP adapter implements, so handler and read-face
 * tests exercise the real merge/publish-gate logic without network.
 */
export interface MemoryOfficialCatalog extends OfficialCatalogUpstream {
	/** Seed or replace the published official entries. */
	setEntries(entries: CatalogEntry[]): void;
	/** Seed asset bytes under an `assets/{contentId}/r{rev}/{file}` key. */
	putAsset(key: string, body: Uint8Array, meta?: { sha256?: string }): void;
	/**
	 * Make every upstream read reject with `error` (simulates an
	 * unreachable official plane); `null` restores normal reads.
	 */
	setFailure(error: Error | null): void;
}

export function createMemoryOfficialCatalog(
	initial: { entries?: CatalogEntry[] } = {},
): MemoryOfficialCatalog {
	let entries = [...(initial.entries ?? [])];
	let failure: Error | null = null;
	const assets = new Map<string, { body: Uint8Array; sha256?: string }>();

	return {
		setEntries(next: CatalogEntry[]) {
			entries = [...next];
		},
		putAsset(key, body, meta) {
			assets.set(key, { body, sha256: meta?.sha256 });
		},
		setFailure(error: Error | null) {
			failure = error;
		},
		async getEntry(contentId: string) {
			if (failure) throw failure;
			return entries.find((entry) => entry.contentId === contentId) ?? null;
		},
		async searchEntries(
			query: CatalogSearchQuery,
		): Promise<CatalogSearchResult> {
			if (failure) throw failure;
			const matched = entries
				.filter((entry) => entryMatches(entry, query))
				.sort(compareEntries);
			return {
				items: matched.slice(query.offset, query.offset + query.limit),
				total: matched.length,
			};
		},
		async head(key: string) {
			if (failure) throw failure;
			const asset = assets.get(key);
			if (!asset) {
				return null;
			}
			return {
				key,
				sizeBytes: asset.body.byteLength,
				...(asset.sha256 ? { sha256: asset.sha256 } : {}),
			};
		},
		async get(key: string): Promise<AssetObject | null> {
			if (failure) throw failure;
			const asset = assets.get(key);
			if (!asset) {
				return null;
			}
			return {
				key,
				sizeBytes: asset.body.byteLength,
				...(asset.sha256 ? { sha256: asset.sha256 } : {}),
				body: asset.body,
			};
		},
	};
}
