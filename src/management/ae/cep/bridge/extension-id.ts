/**
 * CEP Extension Bundle Id for the running build.
 *
 * Injected at build time (`TY_PLUS_EXTENSION_BUNDLE_ID` in
 * `vite.config.ts`, sourced from `cep.config.ts` `id`). Development builds
 * use `app.ty-plus.dev` so a dev bundle can coexist with a release install
 * without Extension Id collisions; release builds keep `app.ty-plus`.
 * See docs/adr/ADR-0005.md.
 */
declare const TY_PLUS_EXTENSION_BUNDLE_ID: string;

export const tyPlusExtensionBundleId =
	typeof TY_PLUS_EXTENSION_BUNDLE_ID === "string" &&
	TY_PLUS_EXTENSION_BUNDLE_ID.trim().length > 0
		? TY_PLUS_EXTENSION_BUNDLE_ID.trim()
		: "app.ty-plus";

/** Full CEP Extension Id (`${bundleId}.${surfaceName}`) for manifest surfaces. */
export const tyPlusExtensionId = (surfaceName: string): string =>
	`${tyPlusExtensionBundleId}.${surfaceName}`;
