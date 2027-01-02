/**
 * Server functions for the public catalog pages.
 *
 * Catalog routes use these functions for server-side transport resolution.
 * The UI maps the resulting union to its empty, not-found and unavailable
 * states.
 */
import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import {
	type CatalogFetchOptions,
	CatalogRequestError,
	type CatalogSearchParams,
	fetchCatalogAssetText,
	fetchCatalogDownload,
	fetchCatalogEntry,
	fetchCatalogSearch,
} from "../lib/catalog/client";
import { catalogOrigin } from "../lib/catalog/config";
import {
	type CatalogFacets,
	catalogFacetsFromEntries,
} from "../lib/catalog/presentation/facets";
import { CATALOG_PAGE_SIZE } from "../lib/catalog/presentation/paging";
import { searchWithPurposeFallback } from "../lib/catalog/presentation/search";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
	CatalogSearchResponse,
} from "../lib/catalog/types";
import { PUBLIC_PAGE_PATHS } from "../lib/publicPages";
import { SITE } from "../lib/site";
import { resolvePublisherUpstream } from "./publisher";

export interface CatalogSearchInput extends CatalogSearchParams {
	/** 1-based page number; converted to `offset` here. */
	page?: number;
}

export type CatalogSearchResult =
	| { status: "ok"; data: CatalogSearchResponse; fallbackQuery?: string }
	| { status: "invalid" }
	| { status: "unavailable" };

export type CatalogDetailResult =
	| {
			status: "ok";
			entry: CatalogEntry;
			/** `null` for external listings or when resolution failed. */
			download: CatalogDownloadDescriptor | null;
			/** True when the descriptor fetch failed (revoked mid-flight,
			 *  backend error) — distinct from "no download exists". */
			downloadError: boolean;
			/** `{origin}/assets/{id}/r{rev}/` base for published media such
			 *  as before/after figures — resolved server-side so the
			 *  catalog origin never leaks into client config. */
			assetBase: string;
	  }
	| { status: "not_found" }
	| { status: "unavailable" };

async function catalogFetchOptions(): Promise<CatalogFetchOptions> {
	const origin = catalogOrigin();
	if (import.meta.env?.VITE_TY_PLUS_CATALOG_ORIGIN?.trim()) {
		return { origin };
	}

	// Same-account Worker reads use the binding and carry the public Web origin.
	const upstream = await resolvePublisherUpstream();
	if (upstream && typeof upstream !== "string") {
		return {
			origin: SITE.url,
			fetchImpl: (input, init) => upstream.fetch(new Request(input, init)),
		};
	}
	return { origin };
}

const toSearchResult = (error: unknown): CatalogSearchResult => {
	if (
		error instanceof CatalogRequestError &&
		error.failure === "invalid_parameter"
	) {
		return { status: "invalid" };
	}
	return { status: "unavailable" };
};

const isNotFound = (error: unknown): boolean =>
	error instanceof CatalogRequestError && error.failure === "content_not_found";

/** Read live entries so publishing or revoking a work updates the sitemap. */
export const catalogSitemapPaths = createServerOnlyFn(
	async (): Promise<string[] | null> => {
		const paths = new Set<string>();
		const limit = 100;
		const maxEntries = 50_000 - PUBLIC_PAGE_PATHS.length;
		try {
			const options = await catalogFetchOptions();
			for (let offset = 0; offset < maxEntries; ) {
				const page = await fetchCatalogSearch({ limit, offset }, options);
				for (const entry of page.items) {
					paths.add(`/catalog/${encodeURIComponent(entry.contentId)}`);
				}
				offset += page.items.length;
				if (offset >= page.total) break;
				if (!page.items.length) return null;
			}
			return [...paths].slice(0, maxEntries);
		} catch {
			return null;
		}
	},
);

/** Paged catalog search (`GET /catalog/v1/contents`). */
export const searchCatalog = createServerFn({ method: "GET" })
	.validator((input: CatalogSearchInput) => input)
	.handler(async ({ data }): Promise<CatalogSearchResult> => {
		const page =
			typeof data.page === "number" && Number.isInteger(data.page)
				? Math.max(1, data.page)
				: 1;
		const limit =
			typeof data.limit === "number" &&
			Number.isInteger(data.limit) &&
			data.limit >= 1 &&
			data.limit <= 100
				? data.limit
				: CATALOG_PAGE_SIZE;
		try {
			const options = await catalogFetchOptions();
			const result = await searchWithPurposeFallback(
				{
					q: data.q,
					category: data.category,
					tag: data.tag,
					platform: data.platform,
					limit,
					offset: Math.max(0, page - 1) * limit,
				},
				(params) => fetchCatalogSearch(params, options),
			);
			return { status: "ok", ...result };
		} catch (error) {
			return toSearchResult(error);
		}
	});

/**
 * Catalog detail and, for hosted entries, its download descriptor.
 * Descriptor failures leave the detail available for retry.
 */
export const getCatalogDetail = createServerFn({ method: "GET" })
	.validator((input: { contentId: string }) => input)
	.handler(async ({ data }): Promise<CatalogDetailResult> => {
		try {
			const options = await catalogFetchOptions();
			const entry = await fetchCatalogEntry(data.contentId, options);
			const download = entry.listing
				? { descriptor: null, failed: false }
				: await fetchCatalogDownload(data.contentId, options).then(
						(descriptor) => ({ descriptor, failed: false }),
						() => ({ descriptor: null, failed: true }),
					);
			return {
				status: "ok",
				entry,
				download: download.descriptor,
				downloadError: download.failed,
				assetBase: `${options.origin.replace(/\/+$/, "")}/assets/${encodeURIComponent(entry.contentId)}/r${entry.revision}/`,
			};
		} catch (error) {
			if (isNotFound(error)) return { status: "not_found" };
			return { status: "unavailable" };
		}
	});

export type CatalogUsageDocResult =
	| { status: "ok"; doc: { text: string; assetBase: string } }
	| { status: "unavailable" };

/**
 * A published text asset (usage notes) for one entry revision, fetched
 * through the catalog origin. Best-effort: failures surface as
 * `unavailable` so the page can fall back to the file list.
 */
export const getCatalogUsageDoc = createServerFn({ method: "GET" })
	.validator(
		(input: { contentId: string; revision: number; fileName: string }) => input,
	)
	.handler(async ({ data }): Promise<CatalogUsageDocResult> => {
		try {
			const doc = await fetchCatalogAssetText(
				data.contentId,
				data.revision,
				data.fileName,
				await catalogFetchOptions(),
			);
			return { status: "ok", doc };
		} catch {
			return { status: "unavailable" };
		}
	});

/**
 * Filter vocabularies present in the published catalog. Best-effort: the
 * v1 API has no facets endpoint, so this enumerates one unfiltered page
 * (API `limit` max is 100) and returns `null` when the catalog cannot be
 * reached — filter selects then degrade to free-text inputs.
 */
export const getCatalogFacets = createServerFn({ method: "GET" }).handler(
	async (): Promise<CatalogFacets | null> => {
		try {
			const result = await fetchCatalogSearch(
				{ limit: 100, offset: 0 },
				await catalogFetchOptions(),
			);
			return catalogFacetsFromEntries(result.items);
		} catch {
			return null;
		}
	},
);
