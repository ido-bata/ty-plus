import { Button, Input } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { formatPlatform } from "../../../lib/catalog/presentation/facets";
import { cluster } from "../../../styles/layout";

const preview = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.375rem",
	justifyContent: "center",
	width: "100%",
	minWidth: 0,
	backgroundColor: "surface.dialog",
	maxWidth: "32.375rem",
	minHeight: "11.25rem",
	paddingBlock: "0.75rem",
	paddingInline: "0.875rem",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	borderRadius: "shell-sm",
	overflowWrap: "anywhere",
});
const metadata = css({
	fontSize: "shell-text",
	lineHeight: "tight",
	color: "text.muted",
	margin: 0,
	overflowWrap: "anywhere",
});
const byline = css({
	fontSize: "text-prompt",
	lineHeight: "tight",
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
		<div className={preview} data-listing-preview>
			<p className={metadata}>
				{platforms
					.split(",")
					.map((value) => formatPlatform(value.trim()))
					.join(", ")}{" "}
				· {t(`dashboard.form.types.${type}`)}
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
			<div className={cluster({ gap: 1 })}>
				<div className={action}>
					<Button
						as="a"
						href={canonicalUrl}
						target="_blank"
						rel="noopener noreferrer"
						variant="primary"
						uiSize="touch"
						fullWidth
					>
						{t("dashboard.workspace.openSource")}
					</Button>
				</div>
				<div className={action}>
					<Button
						type="button"
						variant="primary"
						uiSize="touch"
						fullWidth
						onClick={() => void share()}
					>
						{t("catalog.share.copy")}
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
