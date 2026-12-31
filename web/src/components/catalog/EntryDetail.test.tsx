import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { EntryDetail } from "./EntryDetail";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ to, children }: { to: string; children: ReactNode }) => (
		<a href={to}>{children}</a>
	),
	useRouter: () => ({ invalidate: vi.fn() }),
}));

// UsageDoc reaches the catalog through a server function; stub it so the
// SSR render stays hermetic.
vi.mock("../../server/catalog", () => ({
	getCatalogUsageDoc: vi.fn(),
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

it("shows the ty-plus panel CTA only for presets", () => {
	const preset = { ...entry, type: "preset" as const };
	const presetHtml = renderToString(
		<EntryDetail entry={preset} download={download} />,
	);
	expect(presetHtml).toContain('href="/download"');

	// A plain After Effects script must never push the ty-plus install.
	const scriptHtml = renderToString(
		<EntryDetail entry={entry} download={download} />,
	);
	expect(scriptHtml).not.toContain('href="/download"');
	expect(scriptHtml).not.toContain("Get ty-plus");
});

it("reports an unavailable download when the descriptor fetch failed", () => {
	const html = renderToString(
		<EntryDetail entry={entry} download={null} downloadError />,
	);
	expect(html).toContain("Download unavailable");
	expect(html).not.toContain("Download fit-selection.jsx");
});

it("reports an unavailable download when the descriptor names different bytes", () => {
	const html = renderToString(
		<EntryDetail
			entry={entry}
			download={{ ...download, sha256: "f".repeat(64) }}
		/>,
	);
	expect(html).toContain("Download unavailable");
	expect(html).not.toContain("Download fit-selection.jsx");
});

it("shows neither action nor error when no download descriptor exists", () => {
	const html = renderToString(<EntryDetail entry={entry} download={null} />);
	expect(html).not.toContain("Download fit-selection.jsx");
	expect(html).not.toContain("Download unavailable");
});

it("points usage guidance at the author when a source exists", () => {
	const withSource = {
		...entry,
		author: { name: "ty-plus", url: "https://github.com/ido-bata/ty-plus/" },
	};
	const html = renderToString(
		<EntryDetail entry={withSource} download={download} />,
	);
	expect(html).toContain("instructions are provided by the author");
	expect(html).not.toContain("usage conditions as unverified");
});

it("marks usage conditions unverified when the author published no source", () => {
	const html = renderToString(
		<EntryDetail entry={entry} download={download} />,
	);
	expect(html).toContain("usage conditions as unverified");
	expect(html).not.toContain("instructions are provided by the author");
});
