import { Button, Input } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../../styles/layout";

const preview = css({
	maxWidth: "32.375rem",
	minHeight: "11.25rem",
	padding: "0.875rem",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	borderRadius: "shell-sm",
	overflowWrap: "anywhere",
});
const metadata = css({
	fontSize: "shell-text",
	color: "text.muted",
	margin: 0,
	overflowWrap: "anywhere",
});
const byline = css({
	fontSize: "text-prompt",
	color: "text.muted",
	margin: 0,
	overflowWrap: "anywhere",
});
const titleStyle = css({
	fontSize: "calc(var(--ty-text-size-display-sm) + 0.25rem)",
	lineHeight: "1.275",
	fontWeight: "semibold",
	margin: 0,
	overflowWrap: "anywhere",
});
const action = css({ width: "13.75rem", maxWidth: "100%" });
const actionLabel = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	width: "100%",
	minHeight: "2.75rem",
	paddingInline: "1rem",
	whiteSpace: "normal",
});

export function ListingPreview({
	title,
	version,
	type,
	platforms,
	originalAuthor,
	presenterName,
	canonicalUrl,
}: {
	title: string;
	version: string;
	type: string;
	platforms: string;
	originalAuthor: string;
	presenterName: string;
	canonicalUrl: string;
}) {
	const { t } = useTranslation("web");
	const [copy, setCopy] = useState<"copied" | "manual" | null>(null);
	let source = canonicalUrl;
	try {
		const url = new URL(canonicalUrl);
		source = `${url.host}${url.pathname}`;
	} catch {}
	const share = async () => {
		try {
			await navigator.clipboard.writeText(canonicalUrl);
			setCopy("copied");
		} catch {
			setCopy("manual");
		}
	};
	return (
		<div
			className={`${preview} ${stack({ gap: 2, align: "stretch" })}`}
			data-listing-preview
		>
			<p className={metadata}>
				{platforms} · {t(`dashboard.form.types.${type}`)}
			</p>
			<h2 className={titleStyle}>
				{title} {version}
			</h2>
			<p className={byline}>
				{originalAuthor} · {t("dashboard.workspace.sourceOnly")}
			</p>
			<p className={byline}>
				{t("dashboard.workspace.presenter", {
					name: presenterName || t("dashboard.workspace.unspecified"),
				})}{" "}
				· {source}
			</p>
			<div className={cluster({ gap: 2 })}>
				<div className={action}>
					<Button
						as="a"
						href={canonicalUrl}
						target="_blank"
						rel="noopener noreferrer"
						variant="primary"
						uiSize="content"
						fullWidth
					>
						<span className={actionLabel}>
							{t("dashboard.workspace.openSource")}
						</span>
					</Button>
				</div>
				<div className={action}>
					<Button
						type="button"
						variant="primary"
						uiSize="content"
						fullWidth
						onClick={() => void share()}
					>
						<span className={actionLabel}>{t("catalog.share.copy")}</span>
					</Button>
				</div>
			</div>
			{copy === "copied" ? (
				<span role="status">{t("catalog.share.copied")}</span>
			) : null}
			{copy === "manual" ? (
				<div role="status">
					<p>{t("catalog.share.manualHint")}</p>
					<Input
						value={canonicalUrl}
						readOnly
						aria-label={t("catalog.share.urlLabel")}
						onFocus={(event) => event.currentTarget.select()}
					/>
				</div>
			) : null}
		</div>
	);
}
