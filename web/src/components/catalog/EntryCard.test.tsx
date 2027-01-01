// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { EntryCard } from "./EntryCard";

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children }: { children: ReactNode }) => (
		<a href="/catalog/work-area">{children}</a>
	),
}));

afterEach(cleanup);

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
