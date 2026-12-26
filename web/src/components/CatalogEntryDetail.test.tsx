import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CatalogEntryDetail } from "./CatalogEntryDetail";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ to, children }: { to: string; children: ReactNode }) => (
		<a href={to}>{children}</a>
	),
}));

it("offers the catalog script as a same-origin download", () => {
	const file = {
		name: "fit-selection.jsx",
		size: 2541,
		sha256: "00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98",
	};
	const html = renderToString(
		<CatalogEntryDetail
			entry={{
				contentId: "work-area",
				revision: 1,
				type: "script",
				title: "Work Area from Selection",
				platforms: ["after-effects"],
				author: { name: "ty-plus" },
				license: { id: "MIT" },
				files: [file],
				publishedAt: "2026-12-13T00:00:00Z",
			}}
			download={{
				url: "https://publisher.example.test/assets/work-area/r1/fit-selection.jsx",
				sha256: file.sha256,
				sizeBytes: file.size,
				fileName: file.name,
				revision: 1,
			}}
		/>,
	);
	expect(html).toContain('href="/assets/work-area/r1/fit-selection.jsx"');
	expect(html).toContain('download="fit-selection.jsx"');
});
