import { Button, Input } from "@ty-plus/ui";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { catalogShareUrl } from "../../../lib/catalog/presentation/links";

const status = css({ color: "text.muted", fontSize: "sm" });

const manualBlock = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5rem",
	flexBasis: "100%",
	minWidth: 0,
});

/**
 * Share one catalog work by its canonical URL only — never search
 * filters, session state or device-local data (Issue #1183). Rendered
 * as a compact auxiliary control inside the entry's meta line so it
 * never competes with the primary acquisition action. When the
 * clipboard API refuses (permissions, insecure context, older webviews)
 * the full share text is revealed in a selectable field for manual
 * copy.
 *
 * The shared text names the work, its author and purpose (Issue #1190)
 * so a pasted link carries enough context to be recognized; the
 * canonical URL remains the last line.
 *
 * All rendered nodes are phrasing content (button, spans, input) so the
 * control can sit inside the meta line's <p>.
 */
export function EntryShare({
	contentId,
	title,
	author,
	purpose,
}: {
	contentId: string;
	title?: string;
	author?: string;
	purpose?: string;
}) {
	const { t } = useTranslation("web");
	const [copied, setCopied] = useState(false);
	const [manual, setManual] = useState(false);
	const urlRef = useRef<HTMLInputElement>(null);

	// The share field only renders after a client-side copy attempt, so the
	// URL is always built from the live origin — never a hardcoded host.
	const shareUrl = () => catalogShareUrl(window.location.origin, contentId);
	const shareText = () => {
		const lines = [
			title && author ? `${title} — ${author}` : (title ?? author),
			purpose,
			shareUrl(),
		].filter((line): line is string => Boolean(line));
		return lines.join("\n");
	};

	const copy = async () => {
		setCopied(false);
		try {
			await navigator.clipboard.writeText(shareText());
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
		<>
			<Button
				type="button"
				variant="link"
				uiSize="content"
				onClick={() => void copy()}
			>
				{t("catalog.share.copy")}
			</Button>
			{copied ? (
				<span className={status} role="status">
					{t("catalog.share.copied")}
				</span>
			) : null}
			{manual ? (
				<span className={manualBlock}>
					<span className={status} role="status">
						{t("catalog.share.manualHint")}
					</span>
					<Input
						ref={urlRef}
						readOnly
						value={shareText()}
						aria-label={t("catalog.share.urlLabel")}
						onFocus={(e) => e.currentTarget.select()}
					/>
				</span>
			) : null}
		</>
	);
}
