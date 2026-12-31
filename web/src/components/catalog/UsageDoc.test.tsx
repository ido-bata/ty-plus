// @vitest-environment happy-dom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../i18n";
import { getCatalogUsageDoc } from "../../server/catalog";
import { EntryUsageDoc } from "./UsageDoc";

vi.mock("../../server/catalog", () => ({
	getCatalogUsageDoc: vi.fn(),
}));

afterEach(cleanup);

const mocked = vi.mocked(getCatalogUsageDoc);

const USAGE_MD = [
	"# How to run",
	"",
	"Save the file, then run it via **File > Scripts > Run Script File**.",
	"",
	"- Step one",
	"- Step two with `code`",
	"1. Ordered step",
	"",
	"See [the guide](guide/setup) or ![the panel](images/panel.png).",
	"",
	"```jsx",
	"// fenced code stays literal",
	"```",
	"",
	"[bad link](javascript:alert(1))",
].join("\n");

describe("EntryUsageDoc", () => {
	it("renders the published markdown subset with asset-relative links", async () => {
		mocked.mockResolvedValue({
			status: "ok",
			doc: {
				text: USAGE_MD,
				assetBase: "https://catalog.example.test/assets/work-area/r2/",
			},
		});
		render(
			<EntryUsageDoc contentId="work-area" revision={2} fileName="usage.md" />,
		);

		expect(mocked).toHaveBeenCalledWith({
			data: { contentId: "work-area", revision: 2, fileName: "usage.md" },
		});

		await waitFor(() => expect(screen.getByText("How to run")).toBeTruthy());
		expect(screen.getByText(/File > Scripts > Run Script File/)).toBeTruthy();
		expect(screen.getByText("Step one")).toBeTruthy();
		expect(screen.getByText("code").tagName).toBe("CODE");

		const guide = screen.getByText("the guide");
		expect(guide.getAttribute("href")).toBe(
			"https://catalog.example.test/assets/work-area/r2/guide/setup",
		);
		const image = document.querySelector("img");
		expect(image?.getAttribute("src")).toBe(
			"https://catalog.example.test/assets/work-area/r2/images/panel.png",
		);

		// Unsafe schemes degrade to literal text — never an anchor.
		for (const anchor of document.querySelectorAll("a")) {
			expect(anchor.getAttribute("href") ?? "").not.toContain("javascript:");
		}
		expect(document.body.textContent).toContain("bad link");

		// Fenced code renders as a block, not dropped or inline-parsed.
		const block = document.querySelector("pre code");
		expect(block?.textContent).toContain("// fenced code stays literal");

		// A different list marker must start a new list — unordered and
		// ordered items never merge into one <ul>/<ol>.
		expect(document.querySelectorAll("ul")).toHaveLength(1);
		expect(document.querySelectorAll("ol")).toHaveLength(1);
		expect(screen.getByText("Ordered step").closest("ol")).toBeTruthy();
	});

	it("shows the fallback note when the document cannot be fetched", async () => {
		mocked.mockResolvedValue({ status: "unavailable" });
		render(
			<EntryUsageDoc contentId="work-area" revision={1} fileName="usage.md" />,
		);

		await waitFor(() =>
			expect(screen.getByText(/Usage notes could not be loaded/)).toBeTruthy(),
		);
	});

	it("shows the fallback note when the fetch itself rejects", async () => {
		// A transport failure rejects the server-function promise before the
		// handler's catch can run — the component must not stick on loading.
		mocked.mockRejectedValue(new Error("network down"));
		render(
			<EntryUsageDoc contentId="work-area" revision={1} fileName="usage.md" />,
		);

		await waitFor(() =>
			expect(screen.getByText(/Usage notes could not be loaded/)).toBeTruthy(),
		);
	});
});
