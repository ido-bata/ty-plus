import { createCatalogHandler } from '../src/handler/router';
import type { CatalogManifest } from "../src/contract/types";

/**
 * Cloudflare Workers entry for the catalog delivery face (ADR-0008).
 *
 * The manifest + asset tree are served as Workers Static Assets from the
 * publish pipeline output; this entry only wires the read-only API routes
 * (`/health`, `/catalog/v1/...`) to the shared handler. It never mutates
 * state and holds no secrets.
 */
export interface CatalogWorkerEnv {
	/**
	 * Static Assets binding. The deploy output root (publish pipeline output)
	 * is mounted here: `catalog-manifest.json` at the root, asset tree under
	 * `<contentId>/r<revision>/<fileName>`.
	 */
	ASSETS: { fetch: (request: Request) => Promise<Response> };
}

const MANIFEST_PATH = "/catalog-manifest.json";

export default {
	async fetch(request: Request, env: CatalogWorkerEnv): Promise<Response> {
		const url = new URL(request.url);

		if (request.method !== "GET") {
			return Response.json(
				{
					error: {
						code: "method_not_allowed",
						message: "Only GET is supported.",
					},
				},
				{ status: 405 },
			);
		}

		// The handler builds lazily on first request so a broken manifest
		// surfaces as a 503 (service_unavailable) instead of a cold-start
		// exception that would take the whole isolate down.
		try {
			const manifest = await loadManifest(env, url.origin);
			const handle = createCatalogHandler({
				manifest,
				assets: createAssetsSource(env),
			});
			return await handle(request);
		} catch (error) {
			return Response.json(
				{
					error: {
						code: "service_unavailable",
						message:
							error instanceof Error ? error.message : "Manifest unavailable.",
					},
				},
				{ status: 503 },
			);
		}
	},
};

/**
 * Asset bytes come from the same Static Assets binding. The publish pipeline
 * writes assets at `<contentId>/r<revision>/<fileName>` under the deploy
 * output root; the API surface exposes them under `/assets/...`.
 */
function createAssetsSource(env: CatalogWorkerEnv): {
	get: (
		contentId: string,
		revision: number,
		fileName: string,
	) => Promise<Uint8Array<ArrayBuffer> | null>;
} {
	return {
		async get(contentId, revision, fileName) {
			const response = await env.ASSETS.fetch(
				new Request(
					`https://catalog.assets.invalid/${contentId}/r${revision}/${fileName}`,
				),
			);
			if (!response.ok) {
				return null;
			}
			return new Uint8Array(await response.arrayBuffer());
		},
	};
}

async function loadManifest(
	env: CatalogWorkerEnv,
	origin: string,
): Promise<CatalogManifest> {
	const response = await env.ASSETS.fetch(
		new Request(new URL(MANIFEST_PATH, origin).href),
	);
	if (!response.ok) {
		throw new Error(`Manifest fetch failed: HTTP ${response.status}`);
	}
	return (await response.json()) as CatalogManifest;
}
