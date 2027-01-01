// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import "../../i18n";
import { EntryCard } from "./EntryCard";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children: ReactNode }) => (
		<a href="/catalog/work-area">{children}</a>
	),
}));

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const entry = {
	contentId: "work-area",
	revision: 2,
	type: "script" as const,
	title: "Work Area",
	description: "Fit the selected layers.",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [{ name: "before-after.webp", size: 1, sha256: "a".repeat(64) }],
	publishedAt: "2026-12-13T00:00:00Z",
};

it("shows compact metadata and the published revision-scoped image", () => {
	const html = renderToString(<EntryCard entry={entry} compact />);
	expect(html).toContain("Fit the selected layers.");
	expect(html).toContain("After Effects");
	expect(html).toContain("MIT");
	expect(html).toContain("r2");
	expect(html).toContain("/assets/work-area/r2/before-after.webp");
});

it("does not show the extra figure in dense cards or without a published image", () => {
	expect(renderToString(<EntryCard entry={entry} />)).not.toContain("<figure");
	expect(
		renderToString(<EntryCard entry={{ ...entry, files: [] }} compact />),
	).not.toContain("<figure");
});

it("removes the figure if the published image cannot be loaded", () => {
	render(<EntryCard entry={entry} compact />);
	fireEvent.error(screen.getByAltText("Work Area — before-after.webp"));
	expect(screen.queryByAltText("Work Area — before-after.webp")).toBeNull();
});

it.each([false, true])(
	"renders a text-only link without an image in compact=%s",
	(compact) => {
		const { container } = render(
			<EntryCard entry={{ ...entry, files: [] }} compact={compact} />,
		);
		expect(screen.getAllByRole("link")).toHaveLength(1);
		expect(screen.getByRole("heading", { name: "Work Area" })).toBeTruthy();
		expect(screen.getByText("Fit the selected layers.")).toBeTruthy();
		expect(screen.queryByRole("img")).toBeNull();
		expect(container.querySelector("img")).toBeNull();
		if (!compact) {
			expect(screen.getByText("After Effects · MIT · r2")).toBeTruthy();
			expect(screen.getByText("Details")).toBeTruthy();
		}
	},
);

it("keeps featured metadata with an image-ready card", () => {
	const { container } = render(
		<EntryCard
			entry={{ ...entry, thumbnailUrl: "/thumbnail.webp" }}
			featured
		/>,
	);
	expect(container.querySelector("img")?.getAttribute("src")).toBe(
		"/thumbnail.webp",
	);
	expect(screen.getByText("After Effects · MIT")).toBeTruthy();
});

it("does not duplicate platforms or lazy-load a featured listing thumbnail", () => {
	const external = {
		...entry,
		thumbnailUrl: "/thumbnail.webp",
		listing: {
			relation: "third-party" as const,
			canonicalUrl: "https://example.org",
			targets: [{ url: "https://example.org" }],
		},
	};
	const { container } = render(<EntryCard entry={external} featured />);
	expect(screen.getByText("After Effects · MIT")).toBeTruthy();
	expect(screen.queryByText("After Effects")).toBeNull();
	expect(container.querySelector("img")?.getAttribute("loading")).toBeNull();
});

it("falls back on thumbnail error and retries when the thumbnail URL changes", () => {
	const { container, rerender } = render(
		<EntryCard entry={{ ...entry, files: [], thumbnailUrl: "/first.webp" }} />,
	);
	const image = container.querySelector("img");
	expect(image?.getAttribute("src")).toBe("/first.webp");
	expect(image?.getAttribute("alt")).toBe("");
	if (!image) throw new Error("Expected the thumbnail");
	fireEvent.error(image);
	expect(container.querySelector("img")).toBeNull();
	expect(screen.getByText("Fit the selected layers.")).toBeTruthy();
	rerender(
		<EntryCard entry={{ ...entry, files: [], thumbnailUrl: "/next.webp" }} />,
	);
	expect(container.querySelector("img")?.getAttribute("src")).toBe(
		"/next.webp",
	);
});

it("detects a thumbnail that failed before hydration", () => {
	vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
	vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
		0,
	);
	const { container } = render(
		<EntryCard entry={{ ...entry, files: [], thumbnailUrl: "/broken.webp" }} />,
	);
	expect(container.querySelector("img")).toBeNull();
	expect(screen.getByText("Details")).toBeTruthy();
});

it("uses a real revision-scoped published image for a dense card", () => {
	const html = renderToString(<EntryCard entry={entry} />);
	expect(html).toContain('src="/assets/work-area/r2/before-after.webp"');
	expect(html).toContain('alt=""');
});

it.each([false, true])(
	"does not invent an asset URL for a listing in compact=%s",
	(compact) => {
		const external = {
			...entry,
			listing: {
				relation: "third-party" as const,
				canonicalUrl: "https://example.org",
				purpose: "Original work",
				targets: [{ url: "https://example.org" }],
			},
		};
		const { container } = render(
			<EntryCard entry={external} compact={compact} />,
		);
		expect(container.querySelector("img")).toBeNull();
		expect(screen.getByText("Original work")).toBeTruthy();
	},
);

it("retries the compact figure when the revision changes", () => {
	const { rerender } = render(<EntryCard entry={entry} compact />);
	fireEvent.error(screen.getByAltText("Work Area — before-after.webp"));
	expect(screen.queryByAltText("Work Area — before-after.webp")).toBeNull();
	rerender(<EntryCard entry={{ ...entry, revision: 3 }} compact />);
	expect(
		screen.getByAltText("Work Area — before-after.webp").getAttribute("src"),
	).toBe("/assets/work-area/r3/before-after.webp");
});

it("handles compact thumbnail and figure failures independently", () => {
	const { container, rerender } = render(
		<EntryCard entry={{ ...entry, thumbnailUrl: "/first.webp" }} compact />,
	);
	const thumbnail = container.querySelector('img[alt=""]');
	if (!thumbnail) throw new Error("Expected the thumbnail");
	fireEvent.error(thumbnail);
	expect(screen.getByAltText("Work Area — before-after.webp")).toBeTruthy();
	rerender(
		<EntryCard entry={{ ...entry, thumbnailUrl: "/next.webp" }} compact />,
	);
	fireEvent.error(screen.getByAltText("Work Area — before-after.webp"));
	expect(container.querySelector('img[alt=""]')?.getAttribute("src")).toBe(
		"/next.webp",
	);
});

it("does not repeat the same image as compact thumbnail and figure", () => {
	const html = renderToString(
		<EntryCard
			entry={{
				...entry,
				thumbnailUrl: "/assets/work-area/r2/before-after.webp",
			}}
			compact
		/>,
	);
	expect(html.match(/<img /g)).toHaveLength(1);
	expect(html).not.toContain("<figure");
});
