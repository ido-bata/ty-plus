/**
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ComponentPreviewSection } from './sections/samples/ComponentPreviewSection';

vi.mock("@/management/preset/markdown/compose/LiveEditor.tsx", () => ({
	MarkdownLiveEditor: () => <div data-testid="markdown-editor" />,
}));

vi.mock("@/management/storage/entries/FileEntryList", () => ({
	FileEntryList: () => <div data-testid="directory-browser" />,
}));

vi.mock("@/management/preset/editor/View", () => ({
	Editor: () => <div data-testid="code-editor" />,
}));

describe("ComponentPreviewSection", () => {
	it("renders the preset icon editor with a framed square preview", () => {
		// Issue #143: AccordionSection was removed; sections render
		// directly. There is no "Component Preview" trigger button to
		// click anymore — the sidebar item drives the visibility, but
		// for unit-level rendering of the section itself, the body is
		// mounted unconditionally.
		const { container } = render(<ComponentPreviewSection />);

		expect(screen.getByText("Preset Icon Editor")).toBeInTheDocument();
		const preview = container.querySelector('[aria-label="Icon preview"]');
		expect(preview).toBeTruthy();
		expect(preview?.className).toContain("asp_1/1");
	});
});
