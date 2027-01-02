// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { Search } from "lucide-react";
import { afterEach, expect, it } from "vitest";
import { SearchField } from "./text/SearchField";

afterEach(cleanup);

it("renders the extra-large search field with an 18px icon without changing smaller sizes", () => {
	const { container, rerender } = render(
		<SearchField icon={Search} uiSize="xl" aria-label="Search" />,
	);
	expect(screen.getByRole("searchbox")).toBeTruthy();
	expect(container.querySelector("svg")?.getAttribute("width")).toBe("18");
	const xl = container.firstElementChild?.className;
	rerender(<SearchField icon={Search} uiSize="lg" aria-label="Search" />);
	expect(container.querySelector("svg")?.getAttribute("width")).toBe("16");
	expect(container.firstElementChild?.className).not.toBe(xl);
	rerender(<SearchField icon={Search} uiSize="md" aria-label="Search" />);
	expect(container.querySelector("svg")?.getAttribute("width")).toBe("12");
});
