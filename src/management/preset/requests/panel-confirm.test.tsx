/** @vitest-environment happy-dom */

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { useDeleteConfirm } from "./panel-confirm";

function Harness({ onResult }: { onResult: (v: boolean) => void }) {
	const { confirmDelete, dialog } = useDeleteConfirm();
	const [label, setLabel] = useState<string | null>(null);
	return (
		<div>
			<button
				type="button"
				onClick={async () => {
					const v = await confirmDelete("My Preset", false);
					setLabel(v ? "yes" : "no");
					onResult(v);
				}}
			>
				ask
			</button>
			{label ? <span data-testid="result">{label}</span> : null}
			{dialog}
		</div>
	);
}

describe("useDeleteConfirm (in-panel confirm, #1066)", () => {
	afterEach(() => cleanup());
	it("resolves true only on explicit Delete click", async () => {
		const onResult = vi.fn();
		render(<Harness onResult={onResult} />);
		fireEvent.click(screen.getByRole("button", { name: /ask/i }));
		const card = await screen.findByRole("alertdialog");
		expect(card.textContent).toContain("My Preset");
		fireEvent.click(screen.getByRole("button", { name: /delete/i }));
		await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});

	it("resolves false on Cancel and never deletes", async () => {
		const onResult = vi.fn();
		render(<Harness onResult={onResult} />);
		fireEvent.click(screen.getByRole("button", { name: /ask/i }));
		await screen.findByRole("alertdialog");
		fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
		await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});
});
