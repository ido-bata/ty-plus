import {
	type CatalogAssetStore,
	type CatalogEntry,
	type CatalogManifest,
	createCatalogHandler,
	projectPublicWorkLinks,
} from "@ty-plus/catalog";
import type { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import type { OfficialCatalogUpstream } from "./official/catalog";

/**
 * Unified `/catalog/v1` + `/assets/*` read face (Issue #1023, ADR-0009 §2).
 *
 * One public catalog set serves Web, the public API, and CEP: the official
 * Git-managed entries (read through {@link OfficialCatalogUpstream} over
 * the static catalog Worker's public contract) merged with the community
 * D1 projection (`status='published'` rows only). Both planes feed the
 * same manifest snapshot into the shared `createCatalogHandler`, so
 * filter / sort / pagination / total, the revision-scoped immutable asset
 * URLs, and the sha256 fail-closed check are literally identical across
 * origins.
 *
 * Merge rules:
 * - Official `contentId`s are reserved: publish rejects community
 *   collisions, and on any legacy collision the official entry wins so
 *   official content is never overwritten and official bytes are never
 *   served from a different provider.
 * - Asset routing follows the merged manifest: an official `contentId`
 *   resolves bytes upstream, everything else resolves in the community
 *   `CatalogAssetStore`.
 * - An unreachable official plane raises `CatalogUnavailableError`,
 *   which surfaces as `503 service_unavailable` — never as a silently
 *   smaller result set.
 */
export function createUnifiedCatalogHandler(deps: {
	catalog: SqlCatalogRepo;
	official: OfficialCatalogUpstream;
	assets: CatalogAssetStore;
	now: () => Date;
}): (request: Request) => Promise<Response> {
	const { catalog, official, assets, now } = deps;
	return async (request: Request): Promise<Response> => {
		const [communityEntries, officialResult] = await Promise.all([
			catalog.listPublishedEntries(),
			official.searchEntries({ limit: 10_000, offset: 0 }),
		]);
		const officialEntries = officialResult.items;
		const officialIds = new Set(
			officialEntries.map((entry) => entry.contentId),
		);

		// Community first, official second: on a contentId collision the
		// official entry overwrites, keeping official content authoritative.
		const merged = new Map<string, CatalogEntry>();
		for (const entry of communityEntries) {
			merged.set(entry.contentId, entry);
		}
		for (const entry of officialEntries) {
			if (merged.has(entry.contentId)) {
				console.warn(
					`catalog: contentId "${entry.contentId}" exists in both planes; serving the official entry`,
				);
			}
			merged.set(entry.contentId, entry);
		}

		// Official works carry no package row, so their author SNS links
		// live in the content-scoped `work_links` plane (migration 0006,
		// Issue #1190). Overlay the public projection onto official
		// entries only — community entries already carry their links from
		// the package projection. Official entries have no SemVer work
		// version, so only unversioned announcements project.
		if (officialEntries.length > 0) {
			const contentLinks = await catalog.listContentWorkLinks(
				officialEntries.map((entry) => entry.contentId),
			);
			for (const entry of officialEntries) {
				const rows = contentLinks.get(entry.contentId) ?? [];
				if (rows.length === 0) continue;
				Object.assign(
					entry,
					projectPublicWorkLinks(rows, {
						authorRelation: entry.listing?.relation !== "third-party",
					}),
				);
			}
		}

		const manifest: CatalogManifest = {
			version: 1,
			generatedAt: now().toISOString(),
			entries: [...merged.values()],
		};
		const handle = createCatalogHandler({
			manifest,
			assets: {
				async get(contentId, revision, fileName) {
					const key = `assets/${contentId}/r${revision}/${fileName}`;
					// Asset bytes resolve from the plane that owns the
					// contentId: official entries upstream, community
					// entries in the community asset store.
					const object = officialIds.has(contentId)
						? await official.get(key)
						: await assets.get(key);
					if (!object) {
						return null;
					}
					if (object.body instanceof Uint8Array) {
						// Copy into a fresh ArrayBuffer so the return type
						// satisfies CatalogAssetSource's Uint8Array<ArrayBuffer>.
						return new Uint8Array(object.body);
					}
					return new Uint8Array(await new Response(object.body).arrayBuffer());
				},
			},
		});
		return handle(request);
	};
}
