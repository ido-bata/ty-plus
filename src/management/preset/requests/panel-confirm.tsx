"use client";

import { Button } from "@ty-plus/ui";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { i18n } from "@/management/i18n/index";
import { css } from "@/styled-system/css";

const cardClass = css({
	margin: "auto",
	maxWidth: "calc(100% - 24px)",
	maxHeight: "calc(100% - 24px)",
	padding: "16px",
	border: "1px solid var(--color-border-strong)",
	borderRadius: "8px",
	backgroundColor: "var(--color-surface-dialog)",
	color: "var(--color-text-primary)",
	"&::backdrop": {
		backgroundColor: "var(--color-surface-overlay)",
	},
});

const messageClass = css({
	margin: "0 0 16px",
	whiteSpace: "pre-line",
	overflowWrap: "anywhere",
});

const actionsClass = css({
	display: "flex",
	gap: "8px",
	justifyContent: "flex-end",
});

/**
 * In-panel confirmation card (ty-plus own UI, #1066).
 *
 * Replaces ExtendScript host confirm()/alert() round-trips, which block
 * the AE scripting thread until a human answers a native modal and can
 * stall the whole product when the host never surfaces it. The promise
 * resolves false on cancel; anything but an explicit confirm click is
 * "do not proceed".
 */
export function usePanelConfirm() {
	const [state, setState] = useState<{
		message: string;
		confirmLabel: string;
	} | null>(null);
	const resolverRef = useRef<(value: boolean) => void>(() => {});

	const confirm = useCallback(
		(nextMessage: string, confirmLabel: string): Promise<boolean> =>
			new Promise((resolve) => {
				resolverRef.current = resolve;
				setState({ message: nextMessage, confirmLabel });
			}),
		[],
	);

	const settle = useCallback((value: boolean) => {
		resolverRef.current(value);
		setState(null);
	}, []);

	const isOpen = state !== null;
	const dialogRef = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog || !isOpen) return;
		try {
			dialog.showModal();
		} catch {
			// Environments without modal <dialog> support (some test DOMs)
			// still render the card inline; dismissal stays button-driven.
		}
		return () => {
			try {
				dialog.close();
			} catch {
				// Already closed/unmounted.
			}
		};
	}, [isOpen]);

	const dialog = state ? (
		<dialog
			ref={dialogRef}
			role="alertdialog"
			aria-label={state.message}
			className={cardClass}
			onCancel={(event) => {
				event.preventDefault();
				settle(false);
			}}
			onClose={() => settle(false)}
		>
			<p className={messageClass}>{state.message}</p>
			<div className={actionsClass}>
				<Button variant="default" onClick={() => settle(false)}>
					{i18n.t("shared:buttons.cancel")}
				</Button>
				<Button variant="danger" onClick={() => settle(true)}>
					{state.confirmLabel}
				</Button>
			</div>
		</dialog>
	) : null;

	return { confirm, dialog };
}

/**
 * Delete confirmation built on the shared panel confirm.
 * Resolves false unless the user explicitly confirms in-panel;
 * dismissal never deletes.
 */
export function useDeleteConfirm() {
	const { confirm, dialog } = usePanelConfirm();

	const confirmDelete = useCallback(
		(presetTitle: string, isGroup: boolean): Promise<boolean> => {
			const title = presetTitle || i18n.t("presets:deleteConfirm.untitled");
			const text = i18n.t(
				isGroup
					? "presets:deleteConfirm.group"
					: "presets:deleteConfirm.preset",
				{ title },
			);
			return confirm(text, i18n.t("shared:buttons.delete"));
		},
		[confirm],
	);

	return { confirmDelete, dialog };
}
