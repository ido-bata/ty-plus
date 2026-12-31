import type { CatalogRouteSearch } from "../types";

const clean = (value: unknown): string | undefined => {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed.slice(0, 200) : undefined;
};

const cleanPage = (value: unknown): number | undefined => {
	const parsed =
		typeof value === "number"
			? value
			: typeof value === "string" && value.trim() !== ""
				? Number.parseInt(value, 10)
				: Number.NaN;
	return Number.isInteger(parsed) && parsed >= 1 && parsed <= 10_000
		? parsed
		: undefined;
};

/**
 * Validates `/catalog` URL search params. Unknown keys are dropped; only
 * the documented filters survive so a crafted URL cannot smuggle arbitrary
 * query state into the API call.
 */
export function parseCatalogRouteSearch(
	search: Record<string, unknown>,
): CatalogRouteSearch {
	const q = clean(search.q);
	const category = clean(search.category);
	const tag = clean(search.tag);
	const platform = clean(search.platform);
	const page = cleanPage(search.page);
	return {
		...(q ? { q } : {}),
		...(category ? { category } : {}),
		...(tag ? { tag } : {}),
		...(platform ? { platform } : {}),
		...(page ? { page } : {}),
	};
}
