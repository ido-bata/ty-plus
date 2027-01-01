import { describe, expect, it, vi } from "vitest";
import type { CatalogSearchResponse } from "../types";
import { searchWithPurposeFallback } from "./search";

const response = (total: number): CatalogSearchResponse => ({
	items: [],
	total,
	limit: 20,
	offset: 0,
});

describe("searchWithPurposeFallback", () => {
	it("keeps an original match", async () => {
		const fetchSearch = vi.fn().mockResolvedValue(response(1));
		expect(
			await searchWithPurposeFallback({ q: "背景除去" }, fetchSearch),
		).toEqual({
			data: response(1),
		});
		expect(fetchSearch).toHaveBeenCalledTimes(1);
	});

	it("retries an empty known query without changing the other parameters", async () => {
		const fetchSearch = vi
			.fn()
			.mockResolvedValueOnce(response(0))
			.mockResolvedValueOnce(response(2));
		const params = {
			q: "背景除去",
			offset: 20,
			limit: 20,
			category: "video",
			platform: "ae",
		};
		expect(await searchWithPurposeFallback(params, fetchSearch)).toEqual({
			data: response(2),
			fallbackQuery: "background",
		});
		expect(fetchSearch).toHaveBeenNthCalledWith(2, {
			...params,
			q: "background",
		});
	});

	it("does not retry an unknown query", async () => {
		const fetchSearch = vi.fn().mockResolvedValue(response(0));
		await searchWithPurposeFallback({ q: "未知" }, fetchSearch);
		expect(fetchSearch).toHaveBeenCalledTimes(1);
	});

	it("does not retry a failed request", async () => {
		const fetchSearch = vi.fn().mockRejectedValue(new Error("offline"));
		await expect(
			searchWithPurposeFallback({ q: "背景除去" }, fetchSearch),
		).rejects.toThrow("offline");
		expect(fetchSearch).toHaveBeenCalledTimes(1);
	});
});
