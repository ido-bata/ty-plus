import { Badge } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogListing } from "../../../lib/catalog/types";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const targetList = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.75rem",
	margin: 0,
	padding: 0,
	listStyle: "none",
});

const targetItem = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
});

const targetUrl = css({
	fontFamily: "mono",
	fontSize: "xs",
	wordBreak: "break-all",
});

const note = css({
	fontSize: "sm",
	color: "text.muted",
	margin: 0,
});

/**
 * Public projection of an external canonical listing (Issue #1188).
 * Renders only what the catalog verified: the declared relation, the
 * presenter/original-author strings as supplied, and the HTTPS targets.
 * A `third-party` listing is never presented as author-official.
 */
export function ListingPanel({ listing }: { listing: CatalogListing }) {
	const { t } = useTranslation("web");
	const scopeParts: string[] = [];
	if (listing.licenseScope?.appliesToSource)
		scopeParts.push(t("catalog.listing.licenseSource"));
	if (listing.licenseScope?.appliesToBinary)
		scopeParts.push(t("catalog.listing.licenseBinary"));

	return (
		<div className={stack({ gap: 2 })}>
			<div className={stack({ gap: 1 })}>
				<Badge tone={listing.relation === "author" ? "accent" : "neutral"}>
					{t(`catalog.listing.relation.${listing.relation}`)}
				</Badge>
				<p className={note}>
					{listing.relation === "third-party"
						? t("catalog.listing.thirdPartyNote")
						: t("catalog.listing.authorNote")}
				</p>
			</div>
			{listing.purpose ? <p className={s.body}>{listing.purpose}</p> : null}
			{listing.supportedVersions ? (
				<p className={note}>
					{t("catalog.listing.supportedVersions", {
						versions: listing.supportedVersions,
					})}
				</p>
			) : null}
			{scopeParts.length > 0 ? (
				<p className={note}>
					{t("catalog.listing.licenseScope", {
						scope: scopeParts.join(", "),
					})}
				</p>
			) : null}
			<ul className={targetList}>
				{listing.targets.map((target) => (
					<li className={targetItem} key={target.url}>
						<a
							className={s.accentLink}
							href={target.url}
							rel="noopener noreferrer"
						>
							{target.label ?? target.url}
						</a>
						{target.label ? (
							<span className={targetUrl}>{target.url}</span>
						) : null}
						{target.environment ? (
							<span className={note}>{target.environment}</span>
						) : null}
						{target.installNotes ? (
							<span className={note}>{target.installNotes}</span>
						) : null}
					</li>
				))}
			</ul>
			<p className={note}>
				<a
					className={s.accentLink}
					href={listing.canonicalUrl}
					rel="noopener noreferrer"
				>
					{t("catalog.listing.canonicalLink")}
				</a>
			</p>
		</div>
	);
}
