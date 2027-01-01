// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Badge } from "./Badge";

afterEach(cleanup);

it("preserves the default small badge and supports a medium colored badge", () => {
	const { rerender } = render(<Badge>Status</Badge>);
	const badge = screen.getByText("Status");
	const small = badge.className;
	rerender(<Badge uiSize="sm">Status</Badge>);
	expect(badge.className).toBe(small);
	rerender(<Badge uiSize="md">Status</Badge>);
	expect(badge.className).not.toBe(small);
	expect(badge.hasAttribute("uiSize")).toBe(false);
	const medium = badge.className;
	rerender(
		<Badge uiSize="md" tone="success">
			Status
		</Badge>,
	);
	expect(badge.className).not.toBe(medium);
});
