import { describe, expect, it } from "vitest";
import { parseCatalogEntry } from "./parse";

const external = {
	contentId: "external-tool",
	revision: 1,
	type: "plugin",
	title: "External Tool",
	platforms: ["after-effects"],
	author: { name: "Example author" },
	license: { id: "MIT" },
	files: [],
	listing: {
		relation: "third-party",
		canonicalUrl: "https://example.org/releases",
		targets: [{ url: "https://example.org/releases" }],
	},
	publishedAt: "2026-12-02T00:00:00Z",
};

describe("external listing URLs", () => {
	it.each(["https://", "https://[invalid", "https://%"])(
		"rejects the unparseable canonical URL %s",
		(canonicalUrl) => {
			expect(
				parseCatalogEntry({
					...external,
					listing: { ...external.listing, canonicalUrl },
				}),
			).toBeNull();
		},
	);

	it("preserves the original listing and HTTPS presenter URL", () => {
		const parsed = parseCatalogEntry({
			...external,
			listing: {
				...external.listing,
				presenterName: "Example presenter",
				presenterUrl: "https://example.org/presenter",
			},
		});
		expect(parsed).toMatchObject({
			author: external.author,
			license: external.license,
			listing: {
				...external.listing,
				presenterName: "Example presenter",
				presenterUrl: "https://example.org/presenter",
			},
		});
	});

	it.each(["http://example.org/presenter", "javascript:alert(1)"])(
		"drops non-HTTPS presenter URL %s",
		(presenterUrl) => {
			const parsed = parseCatalogEntry({
				...external,
				listing: {
					...external.listing,
					presenterName: "Example presenter",
					presenterUrl,
				},
			});
			expect(parsed?.listing).toMatchObject({
				presenterName: "Example presenter",
			});
			expect(parsed?.listing?.presenterUrl).toBeUndefined();
		},
	);
});
