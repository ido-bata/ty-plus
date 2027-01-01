import { Button, Notice } from "@ty-plus/ui";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogDownloadDescriptor } from "../../../lib/catalog/types";

const status = css({ marginBlockStart: "0.75rem" });
const statusContent = css({ display: "grid", gap: "0.25rem" });
const statusTitle = css({
	fontSize: "md",
	fontWeight: "medium",
	color: "text.primary",
});
const statusDetail = css({ color: "text.muted", fontSize: "text-md" });
const downloadSlot = css({ minHeight: "2.75rem" });

const statusAction = css({
	marginBlockStart: "0.25rem",
	width: "12.5rem",
	maxWidth: "100%",
});

/**
 * Catalog assets are also served by the site's same-origin relay; prefer
 * that path so the request stays on the public web origin.
 */
function sameOriginAssetPath(url: string): string {
	try {
		const { pathname, search } = new URL(url);
		return pathname.startsWith("/assets/") ? `${pathname}${search}` : url;
	} catch {
		return url;
	}
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", buffer);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

type Phase =
	| "idle"
	| "requesting"
	| "requested"
	| "requested-unverified"
	| "error"
	| "mismatch";

/**
 * Single acquisition area for one catalog file. The button fetches the
 * asset, verifies size and sha256 against the descriptor when the
 * platform allows, then hands the bytes to the browser as a file
 * download.
 *
 * State contract (Issue #1183): exactly one primary action per state —
 * Download while idle/requested, a single Retry after a detectable
 * failure. A completed fetch means the browser was *asked* to save; the
 * success note says "requested" and never claims a finished save. When
 * `crypto.subtle` is unavailable the file is still delivered but the
 * status says verification could not run — an unverified save is never
 * presented as a verified one. Size or checksum mismatch aborts before
 * any save is triggered.
 *
 * Memory: verification buffers the whole asset once (`arrayBuffer`) for
 * the digest. Catalog distribution files are author packages — scripts,
 * presets, docs — in the KiB–low-MiB range (the service caps uploads at
 * 50 MiB), so one buffer per user-initiated download is acceptable; the
 * blob hand-off reuses the same bytes without a second copy.
 */
export function EntryDownload({
	download,
	feedbackTarget,
}: {
	download: CatalogDownloadDescriptor;
	feedbackTarget?: HTMLElement | null;
}) {
	const { t } = useTranslation("web");
	const [phase, setPhase] = useState<Phase>("idle");

	const acquire = async () => {
		if (phase === "requesting") return;
		setPhase("requesting");
		try {
			const response = await fetch(sameOriginAssetPath(download.url));
			if (!response.ok) throw new Error(String(response.status));
			const buffer = await response.arrayBuffer();
			if (buffer.byteLength !== download.sizeBytes) {
				setPhase("mismatch");
				return;
			}
			if (crypto?.subtle) {
				const actual = await sha256Hex(buffer);
				if (actual !== download.sha256.toLowerCase()) {
					setPhase("mismatch");
					return;
				}
				setPhase("requested");
			} else {
				setPhase("requested-unverified");
			}
			const blob = new Blob([buffer]);
			const objectUrl = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = objectUrl;
			anchor.download = download.fileName;
			document.body.append(anchor);
			anchor.click();
			anchor.remove();
			window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
		} catch {
			setPhase("error");
		}
	};

	const busy = phase === "requesting";
	const failed = phase === "error" || phase === "mismatch";
	const feedback =
		failed || phase === "requested" || phase === "requested-unverified" ? (
			<div className={feedbackTarget ? undefined : status}>
				<Notice tone="feedback" role={failed ? "alert" : "status"}>
					<div className={statusContent}>
						<strong className={statusTitle}>
							{t(
								failed
									? "catalog.download.failedTitle"
									: "catalog.download.requestedTitle",
							)}
						</strong>
						<span className={statusDetail}>
							{phase === "requested"
								? t("catalog.download.requested")
								: phase === "requested-unverified"
									? t("catalog.download.requestedUnverified")
									: phase === "mismatch"
										? t("catalog.download.checksumMismatch")
										: t("catalog.download.failedDetail", {
												fileName: download.fileName,
												revision: download.revision,
											})}
						</span>
						{failed ? (
							<div className={statusAction}>
								<Button
									type="button"
									variant="primary"
									uiSize="lg"
									fullWidth
									onClick={() => void acquire()}
								>
									{t("catalog.download.retry")}
								</Button>
							</div>
						) : null}
					</div>
				</Notice>
			</div>
		) : null;

	return (
		<div>
			<div className={downloadSlot}>
				{failed ? null : (
					<Button
						type="button"
						variant="primary"
						uiSize="touch"
						fullWidth
						disabled={busy}
						onClick={() => void acquire()}
					>
						{busy
							? t("catalog.download.preparing")
							: t("catalog.detail.download", { fileName: download.fileName })}
					</Button>
				)}
			</div>
			{feedbackTarget ? createPortal(feedback, feedbackTarget) : feedback}
		</div>
	);
}
