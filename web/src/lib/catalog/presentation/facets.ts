import type { CatalogEntry } from "../types";

/**
 * Filter vocabularies derived from real catalog entries. The v1 API has no
 * facets endpoint, so the site enumerates the values actually present in
 * the published set — a select can never offer a value that matches
 * nothing by construction.
 */
export interface CatalogFacets {
	categories: string[];
	tags: string[];
	platforms: string[];
}

const uniqueSorted = (values: Iterable<string | undefined>): string[] =>
	[...new Set([...values].filter((v): v is string => Boolean(v)))].sort(
		(a, b) => a.localeCompare(b),
	);

export function catalogFacetsFromEntries(
	entries: readonly CatalogEntry[],
): CatalogFacets {
	return {
		categories: uniqueSorted(entries.map((e) => e.category)),
		tags: uniqueSorted(entries.flatMap((e) => e.tags ?? [])),
		platforms: uniqueSorted(entries.flatMap((e) => e.platforms)),
	};
}

/** `after-effects` → `After Effects` for filter labels and identity lines. */
export function formatPlatform(platform: string): string {
	switch (platform.toLowerCase()) {
		case "aviutl":
			return "AviUtl";
		case "aviutl2":
			return "AviUtl2";
		case "obs-studio":
			return "OBS Studio";
	}
	return platform
		.split(/[-_\s]+/)
		.filter(Boolean)
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(" ");
}
