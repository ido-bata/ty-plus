// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../i18n";
import { CatalogSearch } from "../CatalogSearch";
import { BrowseResults } from "./browse/Results";
import { WorkShelf } from "./WorkShelf";

const router = vi.hoisted(() => ({ pathname: "/", navigate: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => router.navigate,
	useRouterState: ({ select }: { select: (value: unknown) => unknown }) =>
		select({ location: { pathname: router.pathname } }),
	Link: ({ children }: { children: ReactNode }) => (
		<a href="/catalog">{children}</a>
	),
}));

afterEach(() => {
	cleanup();
	router.pathname = "/";
	router.navigate.mockReset();
});

const entry = {
	contentId: "work-area",
	revision: 2,
	type: "script" as const,
	title: "Work Area from Selection",
	description: "A real description",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [],
	publishedAt: "2026-12-13T00:00:00Z",
};

it("submits a trimmed query with the selected platform and uses only a published preview tag", () => {
	render(
		<CatalogSearch
			facets={{
				categories: [],
				tags: ["preview"],
				platforms: ["after-effects"],
			}}
		/>,
	);
	fireEvent.change(screen.getByRole("searchbox"), {
		target: { value: "  color  " },
	});
	fireEvent.click(screen.getByRole("button", { name: "After Effects" }));
	expect(
		screen
			.getByRole("button", { name: "After Effects" })
			.getAttribute("aria-pressed"),
	).toBe("true");
	fireEvent.submit(screen.getByRole("search"));
	expect(router.navigate).toHaveBeenLastCalledWith({
		to: "/catalog",
		search: { q: "color", platform: "after-effects" },
	});
	fireEvent.click(screen.getByRole("button", { name: "Preview a selection" }));
	expect(router.navigate).toHaveBeenLastCalledWith({
		to: "/catalog",
		search: { q: "preview", platform: "after-effects" },
	});
});

it("does not invent a preview facet and keeps catalog header search associated with the filter form", () => {
	const { unmount } = render(
		<CatalogSearch facets={{ categories: [], tags: [], platforms: [] }} />,
	);
	expect(
		screen.queryByRole("button", { name: "Preview a selection" }),
	).toBeNull();
	unmount();
	router.pathname = "/catalog";
	render(<CatalogSearch search={{ q: "work" }} />);
	expect(screen.getByRole("searchbox").getAttribute("form")).toBe(
		"catalog-filters",
	);
});

it("uses the featured work and its metadata without applying its copy to other entries", () => {
	const { rerender } = render(<WorkShelf status="ok" featured={entry} />);
	expect(screen.getByText("Fit the work area to your layers")).toBeTruthy();
	expect(screen.getByText("After Effects · MIT")).toBeTruthy();
	rerender(
		<WorkShelf
			status="ok"
			featured={{ ...entry, contentId: "other", title: "Other work" }}
		/>,
	);
	expect(
		screen
			.getAllByText("A real description")
			.some((node) => node.tagName === "P"),
	).toBe(true);
	expect(screen.queryByText("Fit the work area to your layers")).toBeNull();
	rerender(
		<WorkShelf
			status="ok"
			featured={{
				...entry,
				listing: {
					relation: "third-party",
					canonicalUrl: "https://example.org",
					purpose: "External purpose",
					targets: [{ url: "https://example.org" }],
				},
			}}
		/>,
	);
	expect(screen.getByText("External purpose")).toBeTruthy();
	expect(screen.queryByText("Fit the work area to your layers")).toBeNull();
	rerender(<WorkShelf status="unavailable" />);
	expect(screen.getByRole("alert")).toBeTruthy();
});

it("reports zero and one results without an invalid range", () => {
	const { rerender } = render(
		<BrowseResults
			result={{ items: [], total: 0, offset: 0, limit: 24 }}
			search={{}}
			page={1}
		/>,
	);
	expect(screen.getByText("0 results")).toBeTruthy();
	expect(screen.queryByText(/0–0/)).toBeNull();
	rerender(
		<BrowseResults
			result={{ items: [entry], total: 1, offset: 0, limit: 24 }}
			search={{}}
			page={1}
		/>,
	);
	expect(screen.getByText("1 result")).toBeTruthy();
});
