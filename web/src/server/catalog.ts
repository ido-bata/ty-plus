/**
 * Server functions for the public catalog pages.
 *
 * Catalog routes use these functions for server-side transport resolution.
 * The UI maps the resulting union to its empty, not-found and unavailable
 * states.
 */
import { createServerFn } from "@tanstack/react-start";
import {
	type CatalogFetchOptions,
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
import { SITE } from "../lib/site";
import { resolvePublisherUpstream } from "./publisher";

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
				await catalogFetchOptions(),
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
			const options = await catalogFetchOptions();
			const [entry, download] = await Promise.all([
				fetchCatalogEntry(data.contentId, options),
				fetchCatalogDownload(data.contentId, options).catch(() => null),
			]);
			return { status: "ok", entry, download };
		} catch (error) {
			if (isNotFound(error)) return { status: "not_found" };
			return { status: "unavailable" };
		}
	});
