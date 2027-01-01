import { useRouter } from "@tanstack/react-router";
import { Button, monoValueClass, Notice, Surface } from "@ty-plus/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { i18n } from "../../i18n";
import { formatPlatform } from "../../lib/catalog/presentation/facets";
import {
	formatBytes,
	formatPublishedDate,
} from "../../lib/catalog/presentation/format";
import { catalogAssetUrl } from "../../lib/catalog/presentation/links";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
} from "../../lib/catalog/types";
import { stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { EntryDownload } from "./acquisition/EntryDownload";
import { EntryShare } from "./acquisition/EntryShare";
import { DisputeForm } from "./entry/DisputeForm";
import { ListingEvidence } from "./entry/ListingEvidence";
import { ListingPanel } from "./entry/ListingPanel";
import { WorkLinks } from "./entry/WorkLinks";
import { EntryUsageDoc } from "./UsageDoc";

const layout = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		lg: "minmax(0, 44rem) minmax(0, 21.5rem)",
	},
	gridTemplateAreas: {
		base: '"identity" "figures" "acquisition" "usage" "share"',
		lg: '"figures identity" "figures acquisition" "usage acquisition" "share acquisition"',
	},
	columnGap: "1.8125rem",
	rowGap: "1.5rem",
	alignItems: "start",
	'&[data-listing="true"]': {
		gridTemplateAreas: {
			base: '"identity" "figures" "acquisition" "share"',
			lg: '"identity acquisition" "figures acquisition" "share acquisition"',
		},
		gridTemplateRows: { lg: "auto auto 1fr" },
	},
});
const identity = css({ gridArea: "identity", minWidth: 0 });
const figuresArea = css({
	gridArea: "figures",
	minWidth: 0,
	paddingBlockStart: { lg: "2.25rem" },
});
const listingEvidenceArea = css({ gridArea: "figures", minWidth: 0 });
const feedback = css({
	maxWidth: "25rem",
	minHeight: { base: "0", lg: "7rem" },
});
const usageArea = css({ gridArea: "usage", minWidth: 0 });
const shareArea = css({
	gridArea: "share",
	minWidth: 0,
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "1rem",
});
const shareAction = css({ width: "10.875rem", maxWidth: "100%" });
const acquisition = css({
	gridArea: "acquisition",
	minWidth: 0,
	display: "grid",
	gap: "1rem",
});
const panel = css({
	minWidth: 0,
	padding: "1.3125rem",
	backgroundColor: "surface.dialog",
	borderRadius: "surface-card",
});
const title = css({
	fontSize: "2xl",
	fontWeight: "semibold",
	lineHeight: "tight",
	margin: 0,
	overflowWrap: "anywhere",
});
const description = css({
	fontSize: "text-md",
	color: "text.primary",
	margin: 0,
	overflowWrap: "anywhere",
});
const fileName = css({
	fontFamily: "mono",
	fontSize: "text-md",
	wordBreak: "break-all",
});
const panelTitle = css({
	fontSize: "text-body",
	fontWeight: "medium",
	margin: 0,
});
const fileList = css({
	listStyle: "none",
	margin: 0,
	padding: 0,
	fontSize: "text-md",
	color: "text.muted",
	overflowWrap: "anywhere",
});
const metaList = css({ width: "100%", margin: 0 });
const metaItem = css({
	display: "flex",
	justifyContent: "space-between",
	gap: "1rem",
	paddingBlock: "0.75rem",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	fontSize: "sm",
});
const metaLabel = css({
	color: "text.muted",
	flexShrink: 0,
	maxWidth: "45%",
	overflowWrap: "anywhere",
});
const metaValue = css({
	color: "text.primary",
	minWidth: 0,
	margin: 0,
	textAlign: "end",
	overflowWrap: "anywhere",
});
const fileRow = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	paddingBlock: "0.75rem",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	overflowWrap: "anywhere",
});
const usageTitle = css({
	fontSize: "xl",
	fontWeight: "normal",
	margin: 0,
});
const statusDetail = css({ color: "text.muted", fontSize: "sm" });
const figure = css({ margin: 0, minWidth: 0 });
const figureImage = css({
	display: "block",
	maxWidth: "100%",
	height: "auto",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
});
const figureCaption = css({
	fontSize: "xs",
	color: "text.muted",
	marginBlockStart: "0.375rem",
});
const figureFallback = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	padding: "1rem",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	backgroundColor: "surface.widget",
});
const details = css({ marginBlockStart: "1rem" });
const detailsSummary = css({
	cursor: "pointer",
	color: "text.accent",
	fontSize: "sm",
});
const detailsBody = css({ marginBlockStart: "0.75rem" });

const IMAGE_FILE_RE = /\.(png|jpe?g|webp|gif|avif)$/i;
const isUsageDoc = (name: string): boolean => /\.(md|txt)$/i.test(name);

function EntryFigure({
	assetBase,
	file,
	title,
}: {
	assetBase: string;
	file: CatalogEntry["files"][number];
	title: string;
}) {
	const { t } = useTranslation("web");
	const [failed, setFailed] = useState(false);
	const imageRef = useRef<HTMLImageElement>(null);
	useEffect(() => {
		const img = imageRef.current;
		if (img?.complete && img.naturalWidth === 0) setFailed(true);
	}, []);
	if (failed) {
		return (
			<div className={figureFallback} role="note" data-figure-state="failed">
				<span className={monoValueClass}>{file.name}</span>
				<span className={figureCaption}>
					{t("catalog.detail.figureUnavailable")}
				</span>
			</div>
		);
	}
	return (
		<figure className={figure} data-figure-state="loading">
			<img
				ref={imageRef}
				className={figureImage}
				src={catalogAssetUrl(assetBase, file.name)}
				alt={`${title} — ${file.name}`}
				loading="lazy"
				onError={() => setFailed(true)}
			/>
			<figcaption className={figureCaption}>{file.name}</figcaption>
		</figure>
	);
}

function compatibilityLabel(entry: CatalogEntry): string | null {
	const { minAppVersion, maxAppVersion } = entry.compatibility ?? {};
	if (minAppVersion && maxAppVersion)
		return `${minAppVersion} – ${maxAppVersion}`;
	if (minAppVersion) return `≥ ${minAppVersion}`;
	if (maxAppVersion) return `≤ ${maxAppVersion}`;
	return null;
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className={metaItem}>
			<dt className={metaLabel}>{label}</dt>
			<dd className={metaValue}>{children}</dd>
		</div>
	);
}

export function EntryDetail({
	entry,
	download,
	downloadError = false,
	assetBase,
}: {
	entry: CatalogEntry;
	download: CatalogDownloadDescriptor | null;
	downloadError?: boolean;
	assetBase: string;
}) {
	const { t } = useTranslation("web");
	const router = useRouter();
	const compatibility = compatibilityLabel(entry);
	const licenseLabel = entry.license.name ?? entry.license.id;
	const usageDocs = entry.files.filter((file) => isUsageDoc(file.name));
	const figures = entry.files.filter((file) => IMAGE_FILE_RE.test(file.name));
	const primaryFile = entry.files[0];
	const bytesMatch =
		download !== null &&
		primaryFile !== undefined &&
		download.fileName === primaryFile.name &&
		download.sha256.toLowerCase() === primaryFile.sha256.toLowerCase() &&
		download.sizeBytes === primaryFile.size;
	const usableDownload =
		bytesMatch && download !== null && download.revision === entry.revision
			? download
			: null;
	const staleDownload = bytesMatch && download !== null && !usableDownload;
	const showDownloadError = downloadError || (download !== null && !bytesMatch);
	const [feedbackTarget, setFeedbackTarget] = useState<HTMLDivElement | null>(
		null,
	);
	const evidence = (
		<div className={entry.listing ? listingEvidenceArea : figuresArea}>
			{entry.listing ? (
				<ListingEvidence listing={entry.listing} />
			) : (
				<div className={stack({ gap: 2, align: "stretch" })}>
					{figures.map((file) => (
						<EntryFigure
							key={`${assetBase}:${file.name}`}
							assetBase={assetBase}
							file={file}
							title={entry.title}
						/>
					))}
					<div ref={setFeedbackTarget} className={feedback} />
				</div>
			)}
		</div>
	);

	return (
		<div className={layout} data-listing={entry.listing ? "true" : undefined}>
			<div className={identity}>
				<div className={stack({ gap: 2, align: "stretch" })}>
					<p className={s.catalogMetadata}>
						{entry.author.url || entry.authorProfile ? (
							<a
								className={s.accentLink}
								href={entry.author.url ?? entry.authorProfile?.url}
								rel="noopener noreferrer"
							>
								{entry.author.name}
							</a>
						) : (
							entry.author.name
						)}
						{" · "}
						{t(`catalog.type.${entry.type}`)}
						{entry.platforms.length
							? ` · ${entry.platforms.map(formatPlatform).join(" · ")}`
							: null}
					</p>
					<h1 className={title}>{entry.title}</h1>
					{entry.description ? (
						<p className={description}>{entry.description}</p>
					) : null}
				</div>
			</div>

			{entry.listing ? evidence : null}
			<div className={acquisition}>
				<div className={panel}>
					<div className={stack({ gap: 2, align: "stretch" })}>
						<h2 className={panelTitle}>
							{entry.listing
								? t("catalog.listing.title")
								: t("catalog.detail.acquisitionTitle", {
										type: t(`catalog.type.${entry.type}`),
									})}
						</h2>
						{entry.listing ? (
							<ListingPanel listing={entry.listing} />
						) : (
							<>
								<ul className={fileList}>
									{entry.files.map((file) => (
										<li key={file.name}>
											<span className={fileName}>{file.name}</span>
											{" · "}
											{formatBytes(file.size)}
										</li>
									))}
								</ul>
								{usableDownload ? (
									<EntryDownload
										key={usableDownload.url}
										download={usableDownload}
										feedbackTarget={feedbackTarget}
									/>
								) : staleDownload || showDownloadError ? (
									<Notice tone="warning" role="alert">
										<strong>
											{t(
												staleDownload
													? "catalog.download.staleTitle"
													: "catalog.download.unavailableTitle",
											)}
										</strong>
										<br />
										<span className={statusDetail}>
											{t(
												staleDownload
													? "catalog.download.staleDetail"
													: "catalog.download.unavailableDetail",
											)}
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
								) : null}
							</>
						)}
						<dl className={metaList}>
							<MetaItem label={t("catalog.detail.authorLabel")}>
								{entry.author.name}
							</MetaItem>
							<MetaItem label={t("catalog.detail.publishedLabel")}>
								{formatPublishedDate(entry.publishedAt, i18n.language)}
							</MetaItem>
							<MetaItem label={t("catalog.detail.revisionLabel")}>
								{entry.revision}
							</MetaItem>
							<MetaItem label={t("catalog.detail.licenseLabel")}>
								{entry.license.url ? (
									<a
										className={s.accentLink}
										href={entry.license.url}
										rel="noopener noreferrer"
									>
										{licenseLabel}
									</a>
								) : (
									licenseLabel
								)}
							</MetaItem>
							<MetaItem label={t("catalog.detail.platformLabel")}>
								{entry.platforms.map(formatPlatform).join(" · ")}
							</MetaItem>
						</dl>
						<WorkLinks entry={entry} />
						<details className={details}>
							<summary className={detailsSummary}>
								{t("catalog.detail.detailsToggle")}
							</summary>
							<div className={detailsBody}>
								<dl className={metaList}>
									<MetaItem label={t("catalog.detail.compatibility")}>
										{compatibility ?? t("catalog.detail.compatibilityUnknown")}
									</MetaItem>
								</dl>
								{entry.files.map((file) => (
									<div className={fileRow} key={file.name}>
										<div>
											<span className={monoValueClass}>{file.name}</span>
											{" · "}
											{formatBytes(file.size)}
										</div>
										<code className={monoValueClass}>{file.sha256}</code>
									</div>
								))}
							</div>
						</details>
					</div>
				</div>
				<details>
					<summary className={detailsSummary}>
						{t("catalog.dispute.toggle")}
					</summary>
					<div className={detailsBody}>
						<Surface variant="default" padding="md">
							<div className={stack({ gap: 2 })}>
								<h2 className={usageTitle}>{t("catalog.dispute.title")}</h2>
								<p className={s.body}>{t("catalog.dispute.body")}</p>
								<DisputeForm
									contentId={entry.contentId}
									targetUrl={entry.listing?.canonicalUrl}
								/>
							</div>
						</Surface>
					</div>
				</details>
			</div>

			{entry.listing ? null : evidence}
			{!entry.listing ? (
				<div className={usageArea}>
					<div className={stack({ gap: 2, align: "stretch" })}>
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
								key={`${entry.contentId}:${entry.revision}:${file.name}`}
								contentId={entry.contentId}
								revision={entry.revision}
								fileName={file.name}
							/>
						))}
					</div>
				</div>
			) : null}
			<div className={shareArea}>
				<div className={shareAction}>
					<EntryShare
						contentId={entry.contentId}
						title={entry.title}
						author={entry.author.name}
						purpose={entry.description}
					/>
				</div>
				<span className={statusDetail}>{t("catalog.detail.shareHint")}</span>
			</div>
		</div>
	);
}
