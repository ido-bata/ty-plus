import {
	type CatalogAssetStore,
	type CatalogManifest,
	createCatalogHandler,
} from "@ty-plus/catalog";
import type { SqlCatalogRepository } from "@ty-plus/catalog/adapters/catalog-repository";

/**
 * Dynamic `/catalog/v1` + `/assets/*` read face for community packages.
 *
 * The static delivery handler (`createCatalogHandler`) is manifest-
 * snapshot based; the dynamic plane rebuilds that snapshot per request
 * from the D1 projection (`status='published'` rows only) and serves
 * archive bytes from the `CatalogAssetStore` (R2). The wire contract —
 * routes, error envelope, ordering, revision-scoped immutable URLs,
 * sha256 fail-closed check — is identical to the static face because it
 * is literally the same handler.
 */
export function createDynamicCatalogHandler(deps: {
	catalog: SqlCatalogRepository;
	assets: CatalogAssetStore;
	now: () => Date;
}): (request: Request) => Promise<Response> {
	const { catalog, assets, now } = deps;
	return async (request: Request): Promise<Response> => {
		const entries = await catalog.listPublishedEntries();
		const manifest: CatalogManifest = {
			version: 1,
			generatedAt: now().toISOString(),
			entries,
		};
		const handle = createCatalogHandler({
			manifest,
			assets: {
				async get(contentId, revision, fileName) {
					const key = `assets/${contentId}/r${revision}/${fileName}`;
					const object = await assets.get(key);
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
