import { useRouter } from "@tanstack/react-router";
import { Badge, Button, monoValueClass, Notice, Surface } from "@ty-plus/ui";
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
import { ListingPanel } from "./entry/ListingPanel";
import { WorkLinks } from "./entry/WorkLinks";
import { EntryUsageDoc } from "./UsageDoc";

const layout = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", lg: "minmax(0, 5fr) minmax(0, 7fr)" },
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

const metaLine = css({
	display: "flex",
	alignItems: "baseline",
	gap: "0.5rem",
	flexWrap: "wrap",
	fontSize: "sm",
	color: "text.muted",
	margin: 0,
});

const usageTitle = css({
	fontSize: "text-body",
	fontWeight: "semibold",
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

/** One published figure. A failed fetch never leaves a broken-image
 *  frame behind — the slot collapses to a muted note naming the file,
 *  so only figures that actually render are presented as examples. */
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
		// An image whose request failed before hydration fired `error`
		// before React attached onError — the element settles complete
		// with zero natural width, so detect that state on mount.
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
			<span className={metaLabel}>{label}</span>
			<div className={metaValue}>{children}</div>
		</div>
	);
}

/** Published text assets that carry usage documentation (`usage.md`,
 *  `*.txt`). Rendered inline so the work's own instructions are readable
 *  on the page — never paraphrased into claims the catalog cannot back. */
const isUsageDoc = (name: string): boolean => /\.(md|txt)$/i.test(name);

/** Detail view for one published catalog entry. DOM and visual order
 *  follow one semantic hierarchy: what the work is (title, purpose,
 *  author, host, rights) → how to get it → the evidence that shows what
 *  it does (published figures, the author's own usage notes) → secondary
 *  verification data behind a disclosure. */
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
	// The descriptor must name the entry's declared primary file with the
	// same checksum, size AND revision — identical bytes under a different
	// revision are a stale descriptor and must not be distributed silently.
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

	return (
		<div className={stack({ gap: 4 })}>
			{/* Identity — what the work is, who made it, where it runs. */}
			<div className={stack({ gap: 2 })}>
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
				<p className={metaLine}>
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
					<span aria-hidden>·</span>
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
					<span aria-hidden>·</span>
					<span>{formatPublishedDate(entry.publishedAt, i18n.language)}</span>
					<span aria-hidden>·</span>
					<EntryShare
						contentId={entry.contentId}
						title={entry.title}
						author={entry.author.name}
						purpose={entry.description}
					/>
				</p>
			</div>

			<div className={layout}>
				{/* Acquisition — the single place a file is requested. */}
				<Surface variant="default" padding="lg">
					{/* External canonical listings (Issue #1188) serve no
					    hosted bytes — the acquisition panel is the listing's
					    declared targets instead of a download request. */}
					{entry.listing ? <ListingPanel listing={entry.listing} /> : null}
					{/* Keyed by descriptor identity: a different entry or
					    revision remounts so phase state never leaks across
					    acquisitions, and an in-flight request cannot update
					    the new descriptor's display. */}
					{!entry.listing && usableDownload ? (
						<EntryDownload key={usableDownload.url} download={usableDownload} />
					) : staleDownload ? (
						<div className={ctaPanel}>
							<Notice tone="warning" role="alert">
								<strong>{t("catalog.download.staleTitle")}</strong>
								<br />
								<span className={statusDetail}>
									{t("catalog.download.staleDetail")}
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
					{/* Author SNS surface (Issue #1190): acquisition-adjacent
					    for hosted works (next to the download action) and
					    source-adjacent for listings (inside the same panel as
					    the canonical targets). Renders nothing when the work
					    carries no projected links. */}
					<WorkLinks entry={entry} />
					<details className={details}>
						<summary className={detailsSummary}>
							{t("catalog.detail.detailsToggle")}
						</summary>
						<div className={`${stack({ gap: 2 })} ${detailsBody}`}>
							<div className={metaGrid}>
								<MetaItem label={t("catalog.detail.revisionLabel")}>
									{entry.revision}
								</MetaItem>
								<MetaItem label={t("catalog.detail.compatibility")}>
									{compatibility ?? t("catalog.detail.compatibilityUnknown")}
								</MetaItem>
							</div>
							{entry.files.map((file) => (
								<div className={fileRow} key={file.name}>
									<div className={metaValue}>
										<span className={monoValueClass}>{file.name}</span>
										{" · "}
										{formatBytes(file.size)}
									</div>
									<code className={monoValueClass}>{file.sha256}</code>
								</div>
							))}
						</div>
					</details>
				</Surface>

				{/* Evidence — the work's own published figures and usage
				    notes, exactly as the author shipped them. */}
				<div className={col}>
					{/* assetBase carries the revision — a new revision must
					    reset a previous figure failure instead of reusing it. */}
					{figures.map((file) => (
						<EntryFigure
							key={`${assetBase}:${file.name}`}
							assetBase={assetBase}
							file={file}
							title={entry.title}
						/>
					))}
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
							// Keyed by the complete document identity — a revision
							// bump remounts so stale doc state never shows beside
							// the new revision's acquisition data.
							<EntryUsageDoc
								key={`${entry.contentId}:${entry.revision}:${file.name}`}
								contentId={entry.contentId}
								revision={entry.revision}
								fileName={file.name}
							/>
						))}
					</div>
				</div>
			</div>

			{/* Public dispute intake (Issue #1188) — unauthenticated, returns
			    only a receipt number. Collapsed so it never competes with
			    the acquisition path. */}
			<details className={details}>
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
	);
}
