import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	parseCatalogEntry,
	parseDownloadDescriptor,
	parseErrorCode,
	parseSearchResponse,
} from "./parse";

/**
 * Contract test: the parsers in `./parse.ts` are the web client's view of
 * `docs/architecture/catalog/`. The fixture files there are the executable
 * contract — this suite pins the client to them so a contract change that
 * breaks the web UI fails here, not in production.
 */
const FIXTURES = path.resolve(
	__dirname,
	"../../../../docs/architecture/catalog/fixtures/v1",
);

const load = (name: string): unknown =>
	JSON.parse(readFileSync(path.join(FIXTURES, name), "utf8"));

describe("catalog v1 contract fixtures", () => {
	it("accepts the published search response", () => {
		const parsed = parseSearchResponse(load("search-response.published.json"));
		expect(parsed?.items).toHaveLength(2);
		expect(parsed?.total).toBe(2);
		expect(parsed?.items[0]?.contentId).toBe("vintage-film-look");
	});

	it("accepts the preset detail entry", () => {
		const parsed = parseCatalogEntry(load("detail.preset.json"));
		expect(parsed?.title).toBe("Vintage Film Look");
		expect(parsed?.files[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
	});

	it("accepts the error envelope and exposes its code", () => {
		expect(parseErrorCode(load("error.contentNotFound.json"))).toBe(
			"content_not_found",
		);
	});

	it("accepts the download descriptor", () => {
		const parsed = parseDownloadDescriptor(
			load("download-descriptor.preset.json"),
		);
		expect(parsed?.revision).toBe(2);
		expect(parsed?.url.startsWith("https://")).toBe(true);
	});

	it("rejects a search response missing `total`", () => {
		expect(
			parseSearchResponse(load("invalidResponse.missingTotal.json")),
		).toBeNull();
	});

	it("rejects an entry with a malformed sha256", () => {
		expect(parseCatalogEntry(load("invalidEntry.badSha256.json"))).toBeNull();
	});

	it("tolerates unknown fields per the v1 forward-compat rule", () => {
		// `invalidEntry.unknownField.json` is schema-invalid, but the wire
		// contract lets v1 clients ignore unknown fields — the parser must
		// still produce a usable entry rather than dropping the whole page.
		const parsed = parseCatalogEntry(load("invalidEntry.unknownField.json"));
		expect(parsed?.contentId).toBeTruthy();
	});
});

describe("external listing entries", () => {
	const listingEntry = {
		contentId: "external-tool",
		revision: 1,
		type: "script",
		title: "External Tool",
		platforms: ["after-effects"],
		author: { name: "Presenter" },
		license: { id: "MIT" },
		files: [],
		listing: {
			relation: "author",
			canonicalUrl: "https://example.com/tools/external-tool",
			targets: [{ url: "https://example.com/tools/external-tool/get" }],
		},
		publishedAt: "2026-12-02T00:00:00Z",
	};

	it("accepts files:[] + listing and keeps the public projection", () => {
		const parsed = parseCatalogEntry(listingEntry);
		expect(parsed?.files).toEqual([]);
		expect(parsed?.listing?.canonicalUrl).toBe(
			"https://example.com/tools/external-tool",
		);
	});

	it("accepts a partial licenseScope (backend projects declared flags only)", () => {
		const parsed = parseCatalogEntry({
			...listingEntry,
			listing: {
				...listingEntry.listing,
				licenseScope: { appliesToBinary: true },
			},
		});
		expect(parsed?.listing?.licenseScope).toEqual({
			appliesToBinary: true,
		});
	});

	it("rejects a non-boolean licenseScope field", () => {
		expect(
			parseCatalogEntry({
				...listingEntry,
				listing: {
					...listingEntry.listing,
					licenseScope: { appliesToSource: "yes" },
				},
			}),
		).toBeNull();
	});

	it("rejects files+listing together and files:[] without listing", () => {
		const file = {
			name: "x.zip",
			size: 1,
			sha256: "a".repeat(64),
		};
		expect(
			parseCatalogEntry({
				...listingEntry,
				files: [file],
			}),
		).toBeNull();
		expect(
			parseCatalogEntry({
				...listingEntry,
				listing: undefined,
			}),
		).toBeNull();
	});

	it("drops non-HTTPS author/license URLs before they reach an anchor", () => {
		// The publisher rejects these at write time; the parser is the
		// render-side backstop for any producer (official upstream too).
		const parsed = parseCatalogEntry({
			...listingEntry,
			author: { name: "Presenter", url: "javascript:alert(1)" },
			license: { id: "MIT", url: "http://example.com/license" },
		});
		expect(parsed?.author).toEqual({ name: "Presenter" });
		expect(parsed?.license).toEqual({ id: "MIT" });
		const https = parseCatalogEntry({
			...listingEntry,
			author: { name: "Presenter", url: "https://example.com/u" },
			license: { id: "MIT", url: "https://example.com/license" },
		});
		expect(https?.author.url).toBe("https://example.com/u");
		expect(https?.license.url).toBe("https://example.com/license");
	});
});
