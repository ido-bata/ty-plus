/**
 * Server functions for the public catalog pages.
 *
 * These are the only bridge between `apps/web` routes and the catalog
 * Worker: routes never call `fetch` directly, so the origin resolution
 * (`VITE_TY_PLUS_CATALOG_ORIGIN` / mode defaults) stays server-side and
 * every failure mode collapses into a small result union the UI maps to
 * its empty / not-found / unavailable states.
 */
import { createServerFn } from "@tanstack/react-start";
import {
	CatalogRequestError,
	type CatalogSearchParams,
	fetchCatalogDownload,
	fetchCatalogEntry,
	fetchCatalogSearch,
} from "../lib/catalog/client";
import { catalogOrigin } from "../lib/catalog/config";
import { CATALOG_PAGE_SIZE, catalogOffsetForPage } from "../lib/catalog/paging";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
	CatalogSearchResponse,
} from "../lib/catalog/types";

export interface CatalogSearchInput extends CatalogSearchParams {
	/** 1-based page number; converted to `offset` here. */
	page?: number;
}

export type CatalogSearchResult =
	| { status: "ok"; data: CatalogSearchResponse }
	| { status: "invalid" }
	| { status: "unavailable" };

export type CatalogDetailResult =
	| {
			status: "ok";
			entry: CatalogEntry;
			download: CatalogDownloadDescriptor | null;
	  }
	| { status: "not_found" }
	| { status: "unavailable" };

const opts = () => ({ origin: catalogOrigin() });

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

/** Paged catalog search (`GET /catalog/v1/contents`). */
export const searchCatalog = createServerFn({ method: "GET" })
	.validator((input: CatalogSearchInput) => input)
	.handler(async ({ data }): Promise<CatalogSearchResult> => {
		const page =
			typeof data.page === "number" && Number.isInteger(data.page)
				? Math.max(1, data.page)
				: 1;
		try {
			const result = await fetchCatalogSearch(
				{
					q: data.q,
					category: data.category,
					tag: data.tag,
					platform: data.platform,
					limit: CATALOG_PAGE_SIZE,
					offset: catalogOffsetForPage(page),
				},
				opts(),
			);
			return { status: "ok", data: result };
		} catch (error) {
			return toSearchResult(error);
		}
	});

/**
 * Catalog detail (`GET /catalog/v1/contents/{id}`) plus the download
 * descriptor. The descriptor is best-effort: a missing/failed descriptor
 * must not take the detail page down with it.
 */
export const getCatalogDetail = createServerFn({ method: "GET" })
	.validator((input: { contentId: string }) => input)
	.handler(async ({ data }): Promise<CatalogDetailResult> => {
		try {
			const [entry, download] = await Promise.all([
				fetchCatalogEntry(data.contentId, opts()),
				fetchCatalogDownload(data.contentId, opts()).catch(() => null),
			]);
			return { status: "ok", entry, download };
		} catch (error) {
			if (isNotFound(error)) return { status: "not_found" };
			return { status: "unavailable" };
		}
	});
