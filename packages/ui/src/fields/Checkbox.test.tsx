// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Checkbox } from "./choice/Checkbox";

afterEach(cleanup);

it("keeps the touch checkbox native and supports the mixed state", () => {
	const { rerender } = render(
		<Checkbox uiSize="touch" label="Consent" defaultChecked />,
	);
	const input = screen.getByRole("checkbox", {
		name: "Consent",
	}) as HTMLInputElement;
	expect(input.checked).toBe(true);
	expect(input.hasAttribute("uiSize")).toBe(false);
	fireEvent.click(input);
	expect(input.checked).toBe(false);
	rerender(<Checkbox uiSize="touch" label="Consent" indeterminate />);
	expect(input.indeterminate).toBe(true);
	expect(input.getAttribute("aria-checked")).toBe("mixed");
	rerender(<Checkbox uiSize="touch" label="Consent" disabled />);
	expect(input.indeterminate).toBe(false);
	expect(input.disabled).toBe(true);
});
