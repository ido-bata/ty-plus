import { describe, expect, it } from "vitest";
import { formatBytes, formatPublishedDate } from "./format";
import { catalogOffsetForPage, catalogPageCount } from "./paging";
import { parseCatalogRouteSearch } from "./search";

describe("formatBytes", () => {
	it("formats byte sizes across units", () => {
		expect(formatBytes(512)).toBe("512 B");
		expect(formatBytes(2048)).toBe("2 KB");
		expect(formatBytes(1048576)).toBe("1 MB");
		expect(formatBytes(5 * 1024 * 1024)).toBe("5 MB");
	});

	it("returns empty string for invalid input", () => {
		expect(formatBytes(-1)).toBe("");
		expect(formatBytes(Number.NaN)).toBe("");
	});
});

describe("formatPublishedDate", () => {
	it("formats ISO timestamps and passes through invalid input", () => {
		expect(formatPublishedDate("not-a-date", "en")).toBe("not-a-date");
		const formatted = formatPublishedDate("2026-12-01T00:00:00Z", "en");
		expect(formatted).toContain("2026");
	});
});

describe("paging helpers", () => {
	it("computes offsets and page counts", () => {
		expect(catalogOffsetForPage(1)).toBe(0);
		expect(catalogOffsetForPage(3)).toBe(48);
		expect(catalogOffsetForPage(0)).toBe(0);
		expect(catalogPageCount(0)).toBe(1);
		expect(catalogPageCount(25)).toBe(2);
		expect(catalogPageCount(24)).toBe(1);
	});
});

describe("parseCatalogRouteSearch", () => {
	it("keeps only documented keys and coerces types", () => {
		expect(
			parseCatalogRouteSearch({
				q: "  film  ",
				category: "color",
				page: "2",
				unknown: "drop-me",
				limit: "999",
			}),
		).toEqual({ q: "film", category: "color", page: 2 });
	});

	it("drops empty and invalid values", () => {
		expect(
			parseCatalogRouteSearch({ q: "   ", page: "abc", page2: 1 }),
		).toEqual({});
		expect(parseCatalogRouteSearch({ page: 0 })).toEqual({});
		expect(parseCatalogRouteSearch({ page: 2.5 })).toEqual({});
	});
});
