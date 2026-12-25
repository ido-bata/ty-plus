import { Link } from "@tanstack/react-router";
import { Badge, Button, Surface } from "@ty-plus/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { i18n } from "../i18n";
import { formatBytes, formatPublishedDate } from "../lib/catalog/format";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
} from "../lib/catalog/types";
import { stack } from "../styles/layout";
import * as s from "../styles/site";

const metaGrid = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", md: "repeat(2, minmax(0, 1fr))" },
	gap: "1rem",
});

const metaItem = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	minWidth: 0,
});

const metaLabel = css({
	fontSize: "xs",
	fontWeight: "medium",
	textTransform: "uppercase",
	letterSpacing: "wide",
	color: "text.muted",
});

const metaValue = css({
	fontSize: "sm",
	color: "text.primary",
	margin: 0,
	wordBreak: "break-word",
});

const monoValue = css({
	fontFamily: "mono",
	fontSize: "xs",
	wordBreak: "break-all",
});

const fileRow = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	paddingBlock: "0.75rem",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
});

const badgeRow = css({
	display: "flex",
	gap: "0.5rem",
	flexWrap: "wrap",
});

const detailThumb = css({
	inlineSize: "100%",
	blockSize: "auto",
	aspectRatio: "16 / 9",
	objectFit: "cover",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	backgroundColor: "surface.widget",
});

const ctaPanel = css({ marginBlockStart: "0.5rem" });

const externalLink = css({
	color: "text.accent",
	textDecoration: "underline",
	textUnderlineOffset: "2px",
});

function compatibilityLabel(entry: CatalogEntry): string | null {
	const { minAppVersion, maxAppVersion } = entry.compatibility ?? {};
	if (minAppVersion && maxAppVersion)
		return `${minAppVersion} – ${maxAppVersion}`;
	if (minAppVersion) return `≥ ${minAppVersion}`;
	if (maxAppVersion) return `≤ ${maxAppVersion}`;
	return null;
}

function catalogDownloadHref(url: string): string {
	try {
		const { pathname, search } = new URL(url);
		// Catalog assets are also served by the site's same-origin relay.
		return pathname.startsWith("/assets/") ? `${pathname}${search}` : url;
	} catch {
		return url;
	}
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className={metaItem}>
			<span className={metaLabel}>{label}</span>
			<div className={metaValue}>{children}</div>
		</div>
	);
}

/** Detail view for one published catalog entry. */
export function CatalogEntryDetail({
	entry,
	download,
}: {
	entry: CatalogEntry;
	download: CatalogDownloadDescriptor | null;
}) {
	const { t } = useTranslation("web");
	const compatibility = compatibilityLabel(entry);
	const licenseLabel = entry.license.name ?? entry.license.id;

	return (
		<div className={stack({ gap: 4 })}>
			<div className={badgeRow}>
				<Badge tone="accent">{t(`catalog.type.${entry.type}`)}</Badge>
				{entry.platforms.map((platform) => (
					<Badge key={platform} tone="neutral">
						{platform}
					</Badge>
				))}
				{entry.category ? <Badge tone="neutral">{entry.category}</Badge> : null}
				{entry.tags?.map((tag) => (
					<Badge key={tag} tone="neutral">
						{tag}
					</Badge>
				))}
			</div>
			<h1 className={s.h1}>{entry.title}</h1>
			{entry.description ? <p className={s.lead}>{entry.description}</p> : null}
			{entry.thumbnailUrl ? (
				<img
					className={detailThumb}
					src={entry.thumbnailUrl}
					alt={entry.title}
				/>
			) : null}

			<Surface variant="default" padding="lg">
				<div className={metaGrid}>
					<MetaItem label={t("catalog.detail.author")}>
						{entry.author.url ? (
							<a
								className={externalLink}
								href={entry.author.url}
								rel="noopener noreferrer"
							>
								{entry.author.name}
							</a>
						) : (
							entry.author.name
						)}
					</MetaItem>
					<MetaItem label={t("catalog.detail.license")}>
						{entry.license.url ? (
							<a
								className={externalLink}
								href={entry.license.url}
								rel="noopener noreferrer"
							>
								{licenseLabel}
							</a>
						) : (
							licenseLabel
						)}
					</MetaItem>
					<MetaItem label={t("catalog.detail.published")}>
						{formatPublishedDate(entry.publishedAt, i18n.language)}
					</MetaItem>
					<MetaItem label={t("catalog.detail.revision")}>
						r{entry.revision}
					</MetaItem>
					{compatibility ? (
						<MetaItem label={t("catalog.detail.compatibility")}>
							{compatibility}
						</MetaItem>
					) : null}
				</div>
			</Surface>

			<Surface variant="default" padding="lg">
				<h2 className={s.h3}>{t("catalog.detail.files")}</h2>
				{entry.files.map((file) => (
					<div className={fileRow} key={file.name}>
						<div className={metaValue}>
							<span className={monoValue}>{file.name}</span>
							{" · "}
							{formatBytes(file.size)}
						</div>
						<div className={css({ color: "text.muted" })}>
							<span className={metaLabel}>{t("catalog.detail.sha256")}</span>{" "}
							<code className={monoValue}>{file.sha256}</code>
						</div>
					</div>
				))}
				{download ? (
					<div className={ctaPanel}>
						<Button
							as="a"
							href={catalogDownloadHref(download.url)}
							download={download.fileName}
							variant="primary"
							uiSize="md"
							rel="noopener noreferrer"
						>
							{t("catalog.detail.download", {
								fileName: download.fileName,
							})}
						</Button>
					</div>
				) : null}
			</Surface>

			<Surface variant="raised" padding="lg">
				<h2 className={s.h3}>{t("catalog.detail.installTitle")}</h2>
				<p className={s.body}>{t("catalog.detail.installBody")}</p>
				<div className={ctaPanel}>
					<Button as={Link} to="/download" variant="primary" uiSize="md">
						{t("catalog.detail.installCta")}
					</Button>
				</div>
			</Surface>
		</div>
	);
}
