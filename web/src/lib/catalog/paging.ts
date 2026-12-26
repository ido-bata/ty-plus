/**
 * Paging helpers shared by the catalog routes and the server functions.
 * Kept dependency-free so both client and server bundles can import it.
 */

/** Fixed page size for catalog list views (API `limit` max is 100). */
export const CATALOG_PAGE_SIZE = 24;

export const catalogOffsetForPage = (page: number): number =>
	Math.max(0, page - 1) * CATALOG_PAGE_SIZE;

export const catalogPageCount = (total: number): number =>
	Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
