// @vitest-environment happy-dom

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../../i18n";
import { EntryShare } from "./EntryShare";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("shows only the canonical URL when the clipboard fails", async () => {
	vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
		new Error("denied"),
	);
	render(
		<EntryShare
			contentId="sample-plugin"
			title="A title"
			author="An author"
			purpose="A purpose"
		/>,
	);
	fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
	const input = await screen.findByRole("textbox", { name: "Share URL" });
	await waitFor(() =>
		expect((input as HTMLInputElement).value).toBe(
			`${window.location.origin}/catalog/sample-plugin`,
		),
	);
	expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
		`A title — An author\nA purpose\n${window.location.origin}/catalog/sample-plugin`,
	);
});
