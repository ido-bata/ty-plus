// @vitest-environment happy-dom

import {
	cleanup,
	fireEvent,
	render as renderClient,
	screen,
} from "@testing-library/react";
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

const ASSET_BASE = "https://catalog.example.test/assets/work-area/r1/";

const file = {
	name: "fit-selection.jsx",
	size: 2541,
	sha256: "00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98",
};

const figureFile = {
	name: "before-after.webp",
	size: 24806,
	sha256: "8a6cbbba6d5b2fee4af0ec905b9df7f0b879ad22f0801fecd8800f18652472c4",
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

const render = (props: Partial<Parameters<typeof EntryDetail>[0]> = {}) =>
	renderToString(
		<EntryDetail
			entry={entry}
			download={download}
			assetBase={ASSET_BASE}
			{...props}
		/>,
	);

it("offers the catalog script as a single download action", () => {
	const html = render();
	expect(html).toContain("Download fit-selection.jsx");
	// One acquisition area: no second download affordance elsewhere.
	expect(html.match(/Download fit-selection\.jsx/g)).toHaveLength(1);
});

it("puts identity before acquisition and evidence in DOM order", () => {
	const html = render({ entry: { ...entry, files: [file, figureFile] } });
	const titleAt = html.indexOf("Work Area from Selection");
	const downloadAt = html.indexOf("Download fit-selection.jsx");
	const figureAt = html.indexOf(`${ASSET_BASE}before-after.webp`);
	expect(titleAt).toBeGreaterThanOrEqual(0);
	expect(downloadAt).toBeGreaterThan(titleAt);
	expect(figureAt).toBeGreaterThan(downloadAt);
});

it("renders published image files as figures, not empty frames", () => {
	const html = render({ entry: { ...entry, files: [file, figureFile] } });
	expect(html).toContain(`${ASSET_BASE}before-after.webp`);
	// No image file → no figure element at all.
	const bare = render();
	expect(bare).not.toContain("<figure");
});

it("surfaces the published checksum inside the details disclosure", () => {
	const html = render();
	expect(html).toContain(file.sha256);
	expect(html).toContain("Details");
});

it("shares only the canonical work URL near the work identity", () => {
	const html = render();
	expect(html).toContain("Copy link");
	// The share field is revealed only after a client-side copy attempt, so
	// no search state or session data can leak into a shared URL.
	expect(html).not.toContain("/catalog/work-area?");
});

it("keeps the manual share URL usable when clipboard access fails", async () => {
	vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
		new Error("denied"),
	);
	try {
		renderClient(
			<EntryDetail entry={entry} download={download} assetBase={ASSET_BASE} />,
		);
		fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
		const input = await screen.findByRole("textbox", { name: "Share URL" });
		expect((input as HTMLInputElement).value).toBe(
			`${window.location.origin}/catalog/work-area`,
		);
		expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
			`Work Area from Selection — ty-plus\n${window.location.origin}/catalog/work-area`,
		);
	} finally {
		cleanup();
		vi.restoreAllMocks();
	}
});

it("never assumes a preset requires the ty-plus panel", () => {
	// The catalog schema carries no explicit panel contract, so no entry
	// type may push the ty-plus install on its own.
	const preset = { ...entry, type: "preset" as const };
	const presetHtml = render({ entry: preset });
	expect(presetHtml).not.toContain('href="/download"');
	expect(presetHtml).not.toContain("Get ty-plus");
});

it("reports an unavailable download when the descriptor fetch failed", () => {
	const html = render({ download: null, downloadError: true });
	expect(html).toContain("Download unavailable");
	expect(html).not.toContain("Download fit-selection.jsx");
});

it("reports an unavailable download when the descriptor names different bytes", () => {
	const html = render({ download: { ...download, sha256: "f".repeat(64) } });
	expect(html).toContain("Download unavailable");
	expect(html).not.toContain("Download fit-selection.jsx");
});

it("rejects a stale descriptor whose revision differs from the entry", () => {
	// Same file bytes, but the descriptor was issued for another revision —
	// identical content must not be distributed silently under a stale pin.
	const html = render({ download: { ...download, revision: 2 } });
	expect(html).toContain("Update available");
	expect(html).not.toContain("Download fit-selection.jsx");
	// Recovery stays at the same operation position.
	expect(html).toContain("Retry");
});

it("shows neither action nor error when no download descriptor exists", () => {
	const html = render({ download: null });
	expect(html).not.toContain("Download fit-selection.jsx");
	expect(html).not.toContain("Download unavailable");
});

it("points usage guidance at the author when a source exists", () => {
	const withSource = {
		...entry,
		author: { name: "ty-plus", url: "https://github.com/ido-bata/ty-plus/" },
	};
	const html = render({ entry: withSource });
	// Neutral wording — the catalog cannot verify the author's page, so it
	// must not claim instructions exist there. (Apostrophes render escaped.)
	expect(html).toContain("page may have guidance");
	expect(html).not.toContain("usage conditions as unverified");
});

it("marks usage conditions unverified when the author published no source", () => {
	const html = render();
	expect(html).toContain("usage conditions as unverified");
	expect(html).not.toContain("page may have guidance");
});

it("renders an external listing without hosted download or usage states", () => {
	const external = {
		...entry,
		contentId: "sample-plugin",
		type: "plugin" as const,
		files: [],
		listing: {
			relation: "third-party" as const,
			canonicalUrl: "https://example.org/releases",
			presenterName: "Example curator",
			presenterUrl: "https://example.org/releases",
			targets: [{ url: "https://example.org/releases" }],
		},
	};
	const html = render({ entry: external, download: null, downloadError: true });
	expect(html).toContain('data-listing="true"');
	expect(html).not.toContain(">Compatibility</h2>");
	expect(html).not.toContain("Download unavailable");
	expect(html).not.toContain("Retry");
	expect(html).not.toContain("How to use");
	expect(html).not.toContain("usage conditions as unverified");
	expect(html).toContain("Third-party listing");
	expect(html).toContain(
		"This listing was written by someone other than the author.",
	);
	expect(html).toContain("MIT");
	expect(html).toContain("Presenter name: ");
	expect(html).toContain("Example curator");
	expect(html.match(/>MIT</g)).toHaveLength(1);
	expect(html.match(/ty-plus/g)).toHaveLength(2);
	expect(html.match(/href="https:\/\/example\.org\/releases"/g)).toHaveLength(
		1,
	);
});

it("retains distinct target notes while linking each URL only once", () => {
	const external = {
		...entry,
		contentId: "sample-plugin",
		type: "plugin" as const,
		files: [],
		listing: {
			relation: "third-party" as const,
			canonicalUrl: "https://example.org/releases",
			presenterName: "Example curator",
			presenterUrl: "https://example.org/download",
			supportedVersions: "2024–2025",
			targets: [
				{
					url: "https://example.org/releases",
					label: "Source",
					installNotes: "Read the release notes.",
				},
				{
					url: "https://example.org/download",
					label: "Windows",
					environment: "Windows 11",
					installNotes: "Restart the host.",
				},
				{
					url: "https://example.org/download",
					label: "macOS",
					environment: "macOS 14",
					installNotes: "Check permissions.",
				},
			],
		},
	};
	const html = render({ entry: external, download: null, downloadError: true });
	expect(html).toContain("<h2");
	expect(html).toContain(">Compatibility</h2>");
	expect(html).toContain("Supported versions: 2024–2025");
	expect(html.indexOf("Windows 11")).toBeLessThan(
		html.indexOf('href="https://example.org/releases"'),
	);
	expect(html.match(/href="https:\/\/example\.org\/releases"/g)).toHaveLength(
		1,
	);
	expect(html.match(/href="https:\/\/example\.org\/download"/g)).toHaveLength(
		1,
	);
	for (const text of [
		"Source",
		"Windows",
		"macOS",
		"Windows 11",
		"macOS 14",
		"Read the release notes.",
		"Restart the host.",
		"Check permissions.",
	]) {
		expect(html).toContain(text);
	}
});

it("links a distinct HTTPS presenter without duplicating the source", () => {
	const external = {
		...entry,
		contentId: "sample-plugin",
		type: "plugin" as const,
		files: [],
		listing: {
			relation: "third-party" as const,
			canonicalUrl: "https://example.org/releases",
			presenterName: "Example curator",
			presenterUrl: "https://example.org/presenter",
			targets: [{ url: "https://example.org/releases" }],
		},
	};
	const html = render({ entry: external, download: null });
	expect(html).toContain("Presenter name: ");
	expect(html).toContain("Example curator");
	expect(html.match(/href="https:\/\/example\.org\/presenter"/g)).toHaveLength(
		1,
	);
	expect(html.match(/href="https:\/\/example\.org\/releases"/g)).toHaveLength(
		1,
	);
});
