import { Link, useRouter } from "@tanstack/react-router";
import { Badge, Button, Notice, Surface } from "@ty-plus/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { i18n } from "../../i18n";
import { formatPlatform } from "../../lib/catalog/presentation/facets";
import {
	formatBytes,
	formatPublishedDate,
} from "../../lib/catalog/presentation/format";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
	CatalogRouteSearch,
} from "../../lib/catalog/types";
import { stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { EntryDownload } from "./acquisition/EntryDownload";
import { EntryShare } from "./acquisition/EntryShare";
import { EntryThumbnail } from "./EntryThumbnail";
import { EntryUsageDoc } from "./UsageDoc";

const layout = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", lg: "minmax(0, 7fr) minmax(0, 5fr)" },
	gap: { base: "2rem", lg: "3rem" },
	alignItems: "start",
});

const col = css({
	display: "flex",
	flexDirection: "column",
	gap: "1.5rem",
	minWidth: 0,
});

const metaGrid = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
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

const ctaPanel = css({ marginBlockStart: "0.75rem" });

const externalLink = css({
	color: "text.accent",
	textDecoration: "underline",
	textUnderlineOffset: "2px",
});

const sourceLine = css({
	display: "flex",
	alignItems: "baseline",
	gap: "0.5rem",
	flexWrap: "wrap",
	fontSize: "sm",
	color: "text.muted",
});

const usageTitle = css({
	fontSize: "text-body",
	fontWeight: "semibold",
	margin: 0,
});

const statusDetail = css({ color: "text.muted", fontSize: "sm" });

const checksum = css({
	fontSize: "sm",
	marginBlockStart: "0.5rem",
});

const checksumSummary = css({
	cursor: "pointer",
	color: "text.accent",
	fontSize: "sm",
});

function compatibilityLabel(entry: CatalogEntry): string | null {
	const { minAppVersion, maxAppVersion } = entry.compatibility ?? {};
	if (minAppVersion && maxAppVersion)
		return `${minAppVersion} – ${maxAppVersion}`;
	if (minAppVersion) return `≥ ${minAppVersion}`;
	if (maxAppVersion) return `≤ ${maxAppVersion}`;
	return null;
}

/** `https://github.com/ido-bata/ty-plus/` → `github.com/ido-bata/ty-plus` */
function externalUrlLabel(url: string): string {
	try {
		const u = new URL(url);
		return `${u.host}${u.pathname}`.replace(/\/+$/, "");
	} catch {
		return url;
	}
}

function platformList(entry: CatalogEntry): string {
	return entry.platforms.map(formatPlatform).join(", ");
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className={metaItem}>
			<span className={metaLabel}>{label}</span>
			<div className={metaValue}>{children}</div>
		</div>
	);
}

/** Published text assets that carry usage documentation (`usage.md`,
 *  `*.txt`). Rendered inline so the work's own instructions are readable
 *  on the page — never paraphrased into claims the catalog cannot back. */
const isUsageDoc = (name: string): boolean => /\.(md|txt)$/i.test(name);

/** Detail view for one published catalog entry. */
export function EntryDetail({
	entry,
	download,
	downloadError = false,
	backSearch,
}: {
	entry: CatalogEntry;
	download: CatalogDownloadDescriptor | null;
	downloadError?: boolean;
	backSearch?: CatalogRouteSearch;
}) {
	const { t } = useTranslation("web");
	const router = useRouter();
	const compatibility = compatibilityLabel(entry);
	const licenseLabel = entry.license.name ?? entry.license.id;
	const platforms = platformList(entry);
	const usageDocs = entry.files.filter((file) => isUsageDoc(file.name));
	// The descriptor must name the entry's declared primary file with the
	// same checksum and size — a descriptor for different bytes would
	// silently distribute the wrong artifact, so it degrades to the
	// unavailable notice instead.
	const primaryFile = entry.files[0];
	const downloadMatches =
		download !== null &&
		primaryFile !== undefined &&
		download.fileName === primaryFile.name &&
		download.sha256.toLowerCase() === primaryFile.sha256.toLowerCase() &&
		download.sizeBytes === primaryFile.size;
	const usableDownload = downloadMatches ? download : null;
	const showDownloadError =
		downloadError || (download !== null && !downloadMatches);

	return (
		<div className={stack({ gap: 4 })}>
			<div className={layout}>
				{/* Evidence column — the work's own example art, where it comes
				    from, how to run it, and the share action. */}
				<div className={col}>
					<EntryThumbnail
						type={entry.type}
						thumbnailUrl={entry.thumbnailUrl}
						alt={entry.title}
					/>
					{entry.author.url ? (
						<p className={sourceLine}>
							<span>{t("catalog.detail.source")}</span>
							<a
								className={externalLink}
								href={entry.author.url}
								rel="noopener noreferrer"
							>
								{externalUrlLabel(entry.author.url)} ↗
							</a>
						</p>
					) : null}
					{/* Usage — only what the catalog contract can evidence: the
					    declared host platforms, the author's own instructions
					    (linked or marked unverified), and any usage document
					    the author published as a file. No per-type claims the
					    entry does not carry. */}
					<div className={stack({ gap: 2 })}>
						<h2 className={usageTitle}>{t("catalog.detail.usageTitle")}</h2>
						{usageDocs.length === 0 ? (
							<p className={s.body}>
								{entry.author.url
									? t("catalog.detail.usageAuthor")
									: t("catalog.detail.usageUnverified")}
							</p>
						) : null}
						{usageDocs.map((file) => (
							<EntryUsageDoc
								key={file.name}
								contentId={entry.contentId}
								revision={entry.revision}
								fileName={file.name}
							/>
						))}
					</div>
					<EntryShare contentId={entry.contentId} />
				</div>

				{/* Identity + acquisition column. */}
				<div className={col}>
					<div className={stack({ gap: 2 })}>
						<p className={s.muted}>
							{entry.author.name} ·{" "}
							{t("catalog.detail.typeForPlatform", {
								type: t(`catalog.type.${entry.type}`),
								platform: platforms,
							})}
						</p>
						<h1 className={s.h1}>{entry.title}</h1>
						{entry.description ? (
							<p className={s.lead}>{entry.description}</p>
						) : null}
						<div className={badgeRow}>
							<Badge tone="accent">{t(`catalog.type.${entry.type}`)}</Badge>
							{entry.platforms.map((platform) => (
								<Badge key={platform} tone="neutral">
									{formatPlatform(platform)}
								</Badge>
							))}
							{entry.category ? (
								<Badge tone="neutral">{entry.category}</Badge>
							) : null}
						</div>
					</div>

					<Surface variant="default" padding="lg">
						<h2 className={s.h3}>
							{t("catalog.detail.getTitle", {
								type: t(`catalog.type.${entry.type}`),
							})}
						</h2>
						{entry.files.map((file) => (
							<div className={fileRow} key={file.name}>
								<div className={metaValue}>
									<span className={monoValue}>{file.name}</span>
									{" · "}
									{formatBytes(file.size)}
								</div>
							</div>
						))}
						{usableDownload ? (
							<div className={ctaPanel}>
								<EntryDownload download={usableDownload} />
							</div>
						) : showDownloadError ? (
							<div className={ctaPanel}>
								<Notice tone="warning" role="alert">
									<strong>{t("catalog.download.unavailableTitle")}</strong>
									<br />
									<span className={statusDetail}>
										{t("catalog.download.unavailableDetail")}
									</span>
									<div>
										<Button
											type="button"
											variant="secondary"
											uiSize="sm"
											onClick={() => void router.invalidate()}
										>
											{t("catalog.download.retry")}
										</Button>
									</div>
								</Notice>
							</div>
						) : null}
						<details className={checksum}>
							<summary className={checksumSummary}>
								{t("catalog.detail.showChecksum")}
							</summary>
							{entry.files.map((file) => (
								<div className={fileRow} key={file.sha256}>
									<span className={metaLabel}>{file.name}</span>
									<code className={monoValue}>{file.sha256}</code>
								</div>
							))}
						</details>
					</Surface>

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
							<MetaItem label={t("catalog.detail.revisionLabel")}>
								{entry.revision}
							</MetaItem>
							<MetaItem label={t("catalog.detail.platform")}>
								{platforms}
							</MetaItem>
							<MetaItem label={t("catalog.detail.compatibility")}>
								{compatibility ?? t("catalog.detail.compatibilityUnknown")}
							</MetaItem>
						</div>
						{/* The ty-plus panel CTA appears only for presets — the
						    one type whose format is defined by the panel itself.
						    Scripts, plugins and footage must never be pushed
						    toward a ty-plus install they do not need. */}
						{entry.type === "preset" ? (
							<div className={ctaPanel}>
								<Button
									as={Link}
									to="/download"
									variant="secondary"
									uiSize="sm"
								>
									{t("catalog.detail.panelCta")}
								</Button>
							</div>
						) : null}
					</Surface>
				</div>
			</div>

			<p>
				<Button
					as={Link}
					to="/catalog"
					search={backSearch}
					variant="secondary"
					uiSize="sm"
				>
					← {t("catalog.detail.backToCatalog")}
				</Button>
			</p>
		</div>
	);
}
