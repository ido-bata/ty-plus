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
	"````",
	"outer keeps inner ``` as code",
	"```",
	"still inside outer",
	"````",
	"",
	"```",
	"``` trailing text stays code",
	"real close follows",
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
		const blocks = document.querySelectorAll("pre code");
		expect(blocks).toHaveLength(3);
		expect(blocks[0]?.textContent).toContain("// fenced code stays literal");
		// A shorter marker inside a longer fence stays code, and a marker
		// with trailing text never closes the block.
		expect(blocks[1]?.textContent).toContain("```\nstill inside outer");
		expect(blocks[2]?.textContent).toContain(
			"``` trailing text stays code\nreal close follows",
		);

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

	// Unbounded label/URL groups made each unmatched `[` or `[a](` rescan
	// the whole paragraph — quadratic on a 256 KiB document. The bounded
	// pattern must render these runs as literal text in linear time.
	it.each([
		["a run of `[`", "[".repeat(128 * 1024)],
		["a run of `[a](`", "[a](".repeat(32 * 1024)],
	])(
		"renders %s as literal text without stalling",
		async (_label, adversarial) => {
			mocked.mockResolvedValue({
				status: "ok",
				doc: {
					text: adversarial,
					assetBase: "https://catalog.example.test/assets/work-area/r2/",
				},
			});
			const started = performance.now();
			render(
				<EntryUsageDoc
					contentId="work-area"
					revision={1}
					fileName="usage.md"
				/>,
			);

			await waitFor(() =>
				expect(document.body.textContent).toContain(adversarial.slice(0, 64)),
			);
			// The unmatched run produced no links or images.
			expect(document.querySelectorAll("a, img")).toHaveLength(0);
			expect(performance.now() - started).toBeLessThan(4000);
		},
	);
});
