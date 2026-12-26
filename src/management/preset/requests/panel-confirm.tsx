"use client";

import { Button } from "@ty-plus/ui";
import { useCallback, useRef, useState } from "react";

import { i18n } from "@/management/i18n/index";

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

	const dialog = state ? (
		<div
			role="alertdialog"
			aria-label={state.message}
			style={{
				border: "1px solid var(--ty-border, #8884)",
				borderRadius: 8,
				padding: "12px 16px",
				margin: "8px 0",
			}}
		>
			<p style={{ margin: "0 0 12px", whiteSpace: "pre-line" }}>
				{state.message}
			</p>
			<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
				<Button variant="default" onClick={() => settle(false)}>
					{i18n.t("shared:buttons.cancel")}
				</Button>
				<Button variant="danger" onClick={() => settle(true)}>
					{state.confirmLabel}
				</Button>
			</div>
		</div>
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
