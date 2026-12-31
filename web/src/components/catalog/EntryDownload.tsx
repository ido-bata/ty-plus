import { Button, Notice } from "@ty-plus/ui";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogDownloadDescriptor } from "../../lib/catalog/types";

const status = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5rem",
	marginBlockStart: "0.75rem",
});

const statusTitle = css({ fontWeight: "medium", color: "text.primary" });

const statusDetail = css({ color: "text.muted", fontSize: "sm" });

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

type Phase = "idle" | "requesting" | "requested" | "error" | "mismatch";

/**
 * Single acquisition area for one catalog file. The button fetches the
 * asset, verifies it against the descriptor's sha256 when the platform
 * allows, then hands the bytes to the browser as a file download.
 *
 * Honesty contract (Issue #1183): a completed fetch means the browser was
 * *asked* to save — it does not prove the file reached disk, so the
 * success note says "requested" and never claims a finished save. Only
 * detectable failures (HTTP error, transport error, checksum mismatch)
 * surface as errors with an in-place retry.
 */
export function EntryDownload({
	download,
}: {
	download: CatalogDownloadDescriptor;
}) {
	const { t } = useTranslation("web");
	const [phase, setPhase] = useState<Phase>("idle");
	const objectUrl = useRef<string | null>(null);

	const acquire = async () => {
		if (phase === "requesting") return;
		setPhase("requesting");
		try {
			const response = await fetch(sameOriginAssetPath(download.url));
			if (!response.ok) throw new Error(String(response.status));
			const buffer = await response.arrayBuffer();
			if (crypto?.subtle) {
				const actual = await sha256Hex(buffer);
				if (actual !== download.sha256.toLowerCase()) {
					setPhase("mismatch");
					return;
				}
			}
			const blob = new Blob([buffer]);
			objectUrl.current?.startsWith("blob:") &&
				URL.revokeObjectURL(objectUrl.current);
			objectUrl.current = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = objectUrl.current;
			anchor.download = download.fileName;
			document.body.append(anchor);
			anchor.click();
			anchor.remove();
			setPhase("requested");
		} catch {
			setPhase("error");
		}
	};

	const busy = phase === "requesting";

	return (
		<div>
			<Button
				type="button"
				variant="primary"
				uiSize="md"
				disabled={busy}
				onClick={() => void acquire()}
			>
				{t("catalog.detail.download", { fileName: download.fileName })}
			</Button>
			{phase === "requested" ? (
				<div className={status} role="status">
					<p className={statusDetail}>{t("catalog.download.requested")}</p>
				</div>
			) : null}
			{phase === "error" || phase === "mismatch" ? (
				<div className={status}>
					<Notice tone="error" role="alert">
						<strong className={statusTitle}>
							{t("catalog.download.failedTitle")}
						</strong>
						<br />
						<span className={statusDetail}>
							{phase === "mismatch"
								? t("catalog.download.checksumMismatch")
								: t("catalog.download.failedDetail", {
										fileName: download.fileName,
										revision: download.revision,
									})}
						</span>
						<div>
							<Button
								type="button"
								variant="secondary"
								uiSize="sm"
								onClick={() => void acquire()}
							>
								{t("catalog.download.retry")}
							</Button>
						</div>
					</Notice>
				</div>
			) : null}
		</div>
	);
}
