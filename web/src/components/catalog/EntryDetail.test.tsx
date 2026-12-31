import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { EntryDetail } from "./EntryDetail";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ to, children }: { to: string; children: ReactNode }) => (
		<a href={to}>{children}</a>
	),
}));

const file = {
	name: "fit-selection.jsx",
	size: 2541,
	sha256: "00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98",
};

const entry = {
	contentId: "work-area",
	revision: 1,
	type: "script" as const,
	title: "Work Area from Selection",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [file],
	publishedAt: "2026-12-13T00:00:00Z",
};

const download = {
	url: "https://publisher.example.test/assets/work-area/r1/fit-selection.jsx",
	sha256: file.sha256,
	sizeBytes: file.size,
	fileName: file.name,
	revision: 1,
};

it("offers the catalog script as a single download action", () => {
	const html = renderToString(
		<EntryDetail entry={entry} download={download} />,
	);
	expect(html).toContain("Download fit-selection.jsx");
	// One acquisition area: no second download affordance elsewhere.
	expect(html.match(/Download fit-selection\.jsx/g)).toHaveLength(1);
});

it("surfaces the published checksum for verification", () => {
	const html = renderToString(
		<EntryDetail entry={entry} download={download} />,
	);
	expect(html).toContain(file.sha256);
	expect(html).toContain("Show SHA-256 checksums");
});

it("shares only the canonical work URL", () => {
	const html = renderToString(
		<EntryDetail entry={entry} download={download} />,
	);
	expect(html).toContain("Copy link");
	// The share field is revealed only after a client-side copy attempt, so
	// no search state or session data can leak into a shared URL.
	expect(html).not.toContain("/catalog/work-area?");
});
