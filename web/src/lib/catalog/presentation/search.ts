import type { CatalogSearchParams } from "../client";
import type { CatalogRouteSearch, CatalogSearchResponse } from "../types";

const purposeTerms: ReadonlyMap<string, string> = new Map([
	["背景除去", "background"],
	["背景削除", "background"],
	["背景を消す", "background"],
	["背景を切り抜く", "background"],
	["エンコード", "encoder"],
	["エンコーダー", "encoder"],
	["動画出力", "output"],
	["テキストアニメーション", "text animation"],
	["文字アニメーション", "text animation"],
	["文字を動かす", "text animation"],
	["エフェクト", "effects"],
	["編集補助", "editing"],
	["作業範囲", "work area"],
]);

export async function searchWithPurposeFallback(
	params: CatalogSearchParams,
	fetchSearch: (params: CatalogSearchParams) => Promise<CatalogSearchResponse>,
): Promise<{ data: CatalogSearchResponse; fallbackQuery?: string }> {
	const data = await fetchSearch(params);
	const fallbackQuery = params.q
		? purposeTerms.get(params.q.trim())
		: undefined;
	if (data.total !== 0 || !fallbackQuery || fallbackQuery === params.q) {
		return { data };
	}
	return {
		data: await fetchSearch({ ...params, q: fallbackQuery }),
		fallbackQuery,
	};
}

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
