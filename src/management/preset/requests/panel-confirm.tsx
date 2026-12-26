"use client";

import { Button } from "@ty-plus/ui";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { i18n } from "@/management/i18n/index";
import { css } from "@/styled-system/css";
import { dialogClass, surfaceHidden } from "./delete-confirm";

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

type ConfirmRequest = {
	message: string;
	confirmLabel: string;
	resolve: (accepted: boolean) => void;
};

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
	const [request, setRequest] = useState<ConfirmRequest | null>(null);
	const pending = useRef<ConfirmRequest | null>(null);
	const mounted = useRef(false);
	const pageHidden = useRef(false);

	const confirm = useCallback(
		(nextMessage: string, confirmLabel: string): Promise<boolean> =>
			new Promise((resolve) => {
				if (
					!mounted.current ||
					pending.current ||
					pageHidden.current ||
					surfaceHidden()
				) {
					resolve(false);
					return;
				}
				const next = { message: nextMessage, confirmLabel, resolve };
				pending.current = next;
				setRequest(next);
			}),
		[],
	);

	const settle = useCallback((current: ConfirmRequest, accepted: boolean) => {
		if (pending.current !== current) return;
		pending.current = null;
		setRequest(null);
		current.resolve(accepted && !pageHidden.current && !surfaceHidden());
	}, []);

	useLayoutEffect(() => {
		mounted.current = true;
		const abandon = () => {
			const current = pending.current;
			if (current) settle(current, false);
		};
		const onPageHide = () => {
			pageHidden.current = true;
			abandon();
		};
		const onPageShow = () => {
			pageHidden.current = false;
		};
		const onVisibilityChange = () => {
			if (surfaceHidden()) abandon();
		};
		// The keep-alive CEP close path dispatches beforeunload before parking.
		window.addEventListener("beforeunload", abandon);
		window.addEventListener("pagehide", onPageHide);
		window.addEventListener("pageshow", onPageShow);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			mounted.current = false;
			const current = pending.current;
			pending.current = null;
			current?.resolve(false);
			window.removeEventListener("beforeunload", abandon);
			window.removeEventListener("pagehide", onPageHide);
			window.removeEventListener("pageshow", onPageShow);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [settle]);

	const isOpen = request !== null;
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

	const dialog = request ? (
		<dialog
			ref={dialogRef}
			role="alertdialog"
			aria-label={request.message}
			className={dialogClass}
			onCancel={(event) => {
				event.preventDefault();
				settle(request, false);
			}}
			onClose={() => settle(request, false)}
		>
			<p className={messageClass}>{request.message}</p>
			<div className={actionsClass}>
				<Button variant="default" onClick={() => settle(request, false)}>
					{i18n.t("shared:buttons.cancel")}
				</Button>
				<Button variant="danger" onClick={() => settle(request, true)}>
					{request.confirmLabel}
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
