import { Button } from "@ty-plus/ui";
import {
	type ReactElement,
	useCallback,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { createLogger } from "@/management/debug/logger";
import { css } from "@/styled-system/css";

const log = createLogger("preset-execution");

export const dialogClass = css({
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
	justifyContent: "flex-end",
	gap: "8px",
});

type DeleteRequest = {
	title: string;
	isGroup: boolean;
	remove: () => Promise<void>;
};

function DeleteConfirmation({
	request,
	onDecision,
}: {
	request: DeleteRequest;
	onDecision: (confirmed: boolean) => void;
}): ReactElement {
	const { t } = useTranslation("presets");
	const dialogRef = useRef<HTMLDialogElement>(null);
	const messageId = useId();
	useLayoutEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		dialog.showModal();
		return () => dialog.close();
	}, []);

	return (
		<dialog
			ref={dialogRef}
			className={dialogClass}
			role="alertdialog"
			aria-labelledby={messageId}
			data-preset-delete-confirm
			onCancel={(event) => {
				event.preventDefault();
				onDecision(false);
			}}
			onClose={() => onDecision(false)}
		>
			<p id={messageId} className={messageClass}>
				{t(request.isGroup ? "deleteConfirm.group" : "deleteConfirm.preset", {
					title: request.title || t("deleteConfirm.untitled"),
				})}
			</p>
			<div className={actionsClass}>
				<Button
					type="button"
					variant="ghost"
					uiSize="sm"
					data-preset-delete-cancel
					onClick={() => onDecision(false)}
				>
					{t("shared:actions.cancel")}
				</Button>
				<Button
					type="button"
					variant="danger"
					uiSize="sm"
					data-preset-delete-commit
					onClick={() => onDecision(true)}
				>
					{t("shared:actions.delete")}
				</Button>
			</div>
		</dialog>
	);
}

export const surfaceHidden = (): boolean =>
	document.hidden || document.documentElement.style.visibility === "hidden";

export function usePresetDeleteConfirm(): {
	requestDelete: (
		title: string,
		isGroup: boolean,
		remove: DeleteRequest["remove"],
	) => void;
	deleteConfirmation: ReactElement | null;
} {
	const [request, setRequest] = useState<DeleteRequest | null>(null);
	const pending = useRef<DeleteRequest | null>(null);
	const deleting = useRef(false);
	const mounted = useRef(false);

	useLayoutEffect(() => {
		mounted.current = true;

		const abandon = () => {
			pending.current = null;
			setRequest(null);
		};
		const onVisibilityChange = () => {
			if (surfaceHidden()) abandon();
		};
		// Keep-alive CEP surfaces dispatch beforeunload before parking.
		window.addEventListener("beforeunload", abandon);
		window.addEventListener("pagehide", abandon);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			mounted.current = false;
			pending.current = null;
			window.removeEventListener("beforeunload", abandon);
			window.removeEventListener("pagehide", abandon);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, []);

	const requestDelete = useCallback(
		(title: string, isGroup: boolean, remove: DeleteRequest["remove"]) => {
			if (
				!mounted.current ||
				pending.current ||
				deleting.current ||
				surfaceHidden()
			)
				return;
			const next = { title, isGroup, remove };
			pending.current = next;
			setRequest(next);
		},
		[],
	);

	const deleteConfirmation = request ? (
		<DeleteConfirmation
			request={request}
			onDecision={(confirmed) => {
				if (pending.current !== request) return;
				pending.current = null;
				setRequest(null);
				if (!confirmed || surfaceHidden()) return;
				deleting.current = true;
				void request
					.remove()
					.catch((error: unknown) =>
						log.warn("preset delete flow failed", {
							context: { error: String(error) },
						}),
					)
					.finally(() => {
						deleting.current = false;
					});
			}}
		/>
	) : null;

	return { requestDelete, deleteConfirmation };
}
