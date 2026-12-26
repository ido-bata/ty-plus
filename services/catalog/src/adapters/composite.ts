import type {
	CatalogRepo,
	CatalogSearchQuery,
	CatalogSearchResult,
} from "../contract/ports";
import type { CatalogEntry } from "../contract/types";
import { compareEntries } from "./catalog-repo";

/**
 * Composite {@link CatalogRepository} merging two read planes — e.g. the
 * static Git-managed manifest (official content) and the D1-backed dynamic
 * store (community packages) — into the single result set `/catalog/v1`
 * serves (ADR-0009 §2). Visibility rules stay inside each delegate; this
 * class only merges, orders, and paginates.
 */
export class CompositeCatalogRepo implements CatalogRepo {
	constructor(
		private readonly primary: CatalogRepo,
		private readonly secondary: CatalogRepo,
	) {}

	async getEntry(contentId: string): Promise<CatalogEntry | null> {
		return (
			(await this.primary.getEntry(contentId)) ??
			(await this.secondary.getEntry(contentId))
		);
	}

	async searchEntries(query: CatalogSearchQuery): Promise<CatalogSearchResult> {
		const [a, b] = await Promise.all([
			this.primary.searchEntries({ ...query, limit: 10_000, offset: 0 }),
			this.secondary.searchEntries({ ...query, limit: 10_000, offset: 0 }),
		]);
		const merged = [...a.items, ...b.items].sort(compareEntries);
		return {
			items: merged.slice(query.offset, query.offset + query.limit),
			total: a.total + b.total,
		};
	}
}
