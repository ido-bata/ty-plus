// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Button } from "./Button";

afterEach(cleanup);

it("supports the new large and touch sizes and a pill shape without forwarding styling props", () => {
	const { rerender } = render(
		<Button uiSize="xl" shape="pill">
			Search
		</Button>,
	);
	const button = screen.getByRole("button", { name: "Search" });
	const xl = button.className;
	expect(xl).toContain("bdr_full");
	expect(xl).not.toContain("bdr_shell-sm");
	expect(button.hasAttribute("shape")).toBe(false);
	expect(button.hasAttribute("uiSize")).toBe(false);
	rerender(<Button uiSize="touch">Search</Button>);
	expect(screen.getByRole("button", { name: "Search" }).className).not.toBe(xl);
	expect(screen.getByRole("button", { name: "Search" }).className).toContain(
		"white-space_normal",
	);
	expect(
		screen.getByRole("button", { name: "Search" }).className,
	).not.toContain("white-space_nowrap");
});
