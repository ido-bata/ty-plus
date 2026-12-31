import { Button, Input } from "@ty-plus/ui";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { catalogShareUrl } from "../../../lib/catalog/presentation/links";

const row = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5rem",
});

const note = css({ color: "text.muted", fontSize: "sm", margin: 0 });

const status = css({ color: "text.muted", fontSize: "sm", margin: 0 });

/**
 * Share one catalog work by its canonical URL only — never search
 * filters, session state or device-local data (Issue #1183). When the
 * clipboard API refuses (permissions, insecure context, older webviews)
 * the full URL is revealed in a selectable field for manual copy.
 */
export function EntryShare({ contentId }: { contentId: string }) {
	const { t } = useTranslation("web");
	const [copied, setCopied] = useState(false);
	const [manual, setManual] = useState(false);
	const urlRef = useRef<HTMLInputElement>(null);

	// The share field only renders after a client-side copy attempt, so the
	// URL is always built from the live origin — never a hardcoded host.
	const shareUrl = () => catalogShareUrl(window.location.origin, contentId);

	const copy = async () => {
		setCopied(false);
		try {
			await navigator.clipboard.writeText(shareUrl());
			setCopied(true);
			setManual(false);
		} catch {
			setManual(true);
			// Defer focus/select until the field is mounted.
			requestAnimationFrame(() => {
				urlRef.current?.focus();
				urlRef.current?.select();
			});
		}
	};

	return (
		<div className={row}>
			<Button
				type="button"
				variant="secondary"
				uiSize="sm"
				onClick={() => void copy()}
			>
				{t("catalog.share.copy")}
			</Button>
			<p className={note}>{t("catalog.share.note")}</p>
			{copied ? (
				<p className={status} role="status">
					{t("catalog.share.copied")}
				</p>
			) : null}
			{manual ? (
				<div className={row}>
					<p className={status} role="status">
						{t("catalog.share.manualHint")}
					</p>
					<Input
						ref={urlRef}
						readOnly
						value={shareUrl()}
						aria-label={t("catalog.share.urlLabel")}
						onFocus={(e) => e.currentTarget.select()}
					/>
				</div>
			) : null}
		</div>
	);
}
