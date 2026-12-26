/** @vitest-environment happy-dom */

import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
	askDeleteSourceConfirm,
	askSupportRootCopyConfirm,
} from "@/management/setting/persistence/locations/pathsChangeAlerts";
import { useDeleteConfirm, usePanelConfirm } from "./panel-confirm";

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

function RelocationHarness({
	onResult,
	move,
	remove,
}: {
	onResult: (request: string, accepted: boolean) => void;
	move: () => void;
	remove: () => void;
}) {
	const { confirm, dialog } = usePanelConfirm();
	return (
		<>
			<button
				type="button"
				onClick={async () => {
					const accepted = await confirm("Move Support Root?", "Move");
					onResult("move", accepted);
					if (!accepted) return;
					const copy = await askSupportRootCopyConfirm(confirm);
					onResult("copy", copy === "yes");
					if (copy !== "yes") return;
					move();
					const acceptedRemove =
						(await askDeleteSourceConfirm(confirm, "/fixture/old")) === "yes";
					onResult("remove", acceptedRemove);
					if (acceptedRemove) remove();
				}}
			>
				Relocate
			</button>
			<button
				type="button"
				onClick={async () => {
					onResult("other", await confirm("Other request", "Continue"));
				}}
			>
				Other
			</button>
			{dialog}
		</>
	);
}

describe("panel confirmation lifetime", () => {
	afterEach(cleanup);

	function setup() {
		const onResult = vi.fn();
		const move = vi.fn();
		const remove = vi.fn();
		const view = render(
			<RelocationHarness onResult={onResult} move={move} remove={remove} />,
		);
		fireEvent.click(screen.getByRole("button", { name: "Relocate" }));
		return { ...view, onResult, move, remove };
	}

	it("declines overlapping requests and preserves the visible decision", async () => {
		const { onResult, move, remove } = setup();
		fireEvent.click(screen.getByRole("button", { name: "Other" }));
		await waitFor(() => expect(onResult).toHaveBeenCalledWith("other", false));
		expect(screen.getByRole("alertdialog")).toHaveTextContent(
			"Move Support Root?",
		);
		fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
		await waitFor(() => expect(onResult).toHaveBeenCalledWith("move", false));
		expect(move).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
	});

	it("settles a pending decision when the component unmounts", async () => {
		const { unmount, onResult, move, remove } = setup();
		unmount();
		await waitFor(() => expect(onResult).toHaveBeenCalledWith("move", false));
		expect(move).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
	});

	it("abandons the copy decision when the document is hidden", async () => {
		const { onResult, move, remove } = setup();
		fireEvent.click(screen.getByRole("button", { name: "Move" }));
		await screen.findByRole("alertdialog", {
			name: /copy settings and the ty-plus folder/i,
		});
		const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
		try {
			fireEvent(document, new Event("visibilitychange"));
			await waitFor(() => expect(onResult).toHaveBeenCalledWith("copy", false));
			expect(screen.queryByRole("alertdialog")).toBeNull();
			expect(move).not.toHaveBeenCalled();
			expect(remove).not.toHaveBeenCalled();
		} finally {
			hidden.mockRestore();
		}
	});

	it.each(["beforeunload", "pagehide"])(
		"abandons source deletion on %s and allows a fresh request after reopen",
		async (event) => {
			const { onResult, move, remove } = setup();
			fireEvent.click(screen.getByRole("button", { name: "Move" }));
			fireEvent.click(await screen.findByRole("button", { name: "Yes" }));
			const removeButton = await screen.findByRole("button", {
				name: "Delete",
			});
			fireEvent(window, new Event(event));
			await waitFor(() =>
				expect(onResult).toHaveBeenCalledWith("remove", false),
			);
			expect(screen.queryByRole("alertdialog")).toBeNull();
			fireEvent(window, new Event("pageshow"));
			fireEvent.click(screen.getByRole("button", { name: "Other" }));
			fireEvent.click(removeButton);
			fireEvent.click(screen.getByRole("button", { name: "Continue" }));
			await waitFor(() => expect(onResult).toHaveBeenCalledWith("other", true));
			expect(move).toHaveBeenCalledTimes(1);
			expect(remove).not.toHaveBeenCalled();
		},
	);
});
