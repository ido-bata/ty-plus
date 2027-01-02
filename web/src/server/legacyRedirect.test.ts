import { describe, expect, it } from "vitest";
import { legacyRedirect } from "./legacyRedirect";

const OLD_ORIGIN = "https://ty-plus-web.ty-plus-catalog.workers.dev";

describe("legacy public-page redirect", () => {
	it.each(["GET", "HEAD"])(
		"preserves the path and catalog filters for %s",
		(method) => {
			const request = new Request(
				`${OLD_ORIGIN}/catalog/work-area/?q=fit+selection&tag=editing&page=2&code=private&state=private`,
				{
					method,
					headers: {
						Authorization: "Bearer private",
						Cookie: "session=private",
					},
				},
			);
			const response = legacyRedirect(request);
			expect(response?.status).toBe(302);
			expect(response?.headers.get("Location")).toBe(
				"https://ty-plus.cc/catalog/work-area/?q=fit+selection&tag=editing&page=2",
			);
			expect(response?.headers.get("Cache-Control")).toBe("no-store");
			expect(response?.headers.has("Set-Cookie")).toBe(false);
		},
	);

	it.each([
		"/auth/v1/github/callback?code=private",
		"/publisher/v1/packages",
		"/catalog/v1",
		"/catalog/v1/contents",
		"/catalog/v1/contents/work-area/download",
		"/dashboard",
		"/assets/work-area/r2/fit-selection.jsx",
		"/assets/index.js",
		"/releases.atom",
		"/sitemap.xml",
		"/not-a-public-page",
	])("leaves %s to the original handler", (path) => {
		expect(legacyRedirect(new Request(OLD_ORIGIN + path))).toBeUndefined();
	});

	it("cannot redirect requests for the new host or writes to public paths", () => {
		expect(
			legacyRedirect(new Request("https://ty-plus.cc/catalog")),
		).toBeUndefined();
		expect(
			legacyRedirect(new Request(`${OLD_ORIGIN}/catalog`, { method: "POST" })),
		).toBeUndefined();
	});
});
