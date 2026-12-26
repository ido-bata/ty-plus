/**
 * Catalog API origin resolution.
 *
 * Since Issue #1023 the public catalog is ONE unified set served by the
 * publisher Worker (`/catalog/v1` merges the official Git-managed plane
 * with the community D1 projection), so the default origin is the
 * publisher Worker of the matching environment — the same origin the
 * same-origin relay and CEP product builds use.
 *
 * `VITE_TY_PLUS_CATALOG_ORIGIN` overrides everything and is the supported
 * way to point a deployment at a non-default catalog API (staging, a
 * local `cf` preview, etc.). Without it the origin follows the Vite
 * mode: `vite build --mode production` talks to the production
 * publisher, every other build defaults to the preview publisher.
 *
 * Origins mirror `services/publisher/deployment.json` — the canonical
 * deployment registry. Keep them in sync when the Workers are renamed.
 */

const PREVIEW_ORIGIN =
	"https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev";
const PRODUCTION_ORIGIN =
	"https://ty-plus-publisher.ty-plus-catalog.workers.dev";

interface CatalogEnv {
	VITE_TY_PLUS_CATALOG_ORIGIN?: string;
	MODE?: string;
}

const normalizeOrigin = (value: string): string => value.replace(/\/+$/, "");

/**
 * Resolves the catalog API origin. `env` is injectable for tests; the
 * default reads Vite's `import.meta.env` (safe when undefined under
 * plain Node test runners).
 */
export function catalogOrigin(
	env: CatalogEnv | undefined = import.meta.env as CatalogEnv | undefined,
): string {
	const override = env?.VITE_TY_PLUS_CATALOG_ORIGIN;
	if (typeof override === "string" && override.trim().length > 0) {
		return normalizeOrigin(override.trim());
	}
	return env?.MODE === "production" ? PRODUCTION_ORIGIN : PREVIEW_ORIGIN;
}
