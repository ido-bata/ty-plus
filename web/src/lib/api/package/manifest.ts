/**
 * Build `ty-plus.manifest.json` content from publish-form fields
 * (Issue #1062). The web form is the single source of truth for a
 * non-developer upload: the same values feed both the package-create
 * request and the manifest injected into the ZIP, so the two can never
 * drift apart. The manifest contract itself is unchanged.
 */
import type { TyPlusManifest } from "@ty-plus/catalog";

export interface PackageManifestInput {
	contentId: string;
	version: string;
	type: TyPlusManifest["type"];
	title: string;
	description: string;
	category?: string;
	tags?: string[];
	platforms: string[];
	compatibility?: TyPlusManifest["compatibility"];
	license: TyPlusManifest["license"];
	install?: TyPlusManifest["install"];
}

/** Serialize a manifest for ZIP injection. Key order matches the schema docs. */
export function buildManifestJson(input: PackageManifestInput): string {
	const manifest: TyPlusManifest = {
		manifestVersion: 1,
		contentId: input.contentId,
		version: input.version,
		type: input.type,
		title: input.title,
		description: input.description,
		...(input.category ? { category: input.category } : {}),
		...(input.tags && input.tags.length > 0 ? { tags: input.tags } : {}),
		platforms: input.platforms,
		...(input.compatibility ? { compatibility: input.compatibility } : {}),
		license: input.license,
		install: input.install ?? {},
	};
	return JSON.stringify(manifest, null, 2);
}
