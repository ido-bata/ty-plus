import { Badge, Button } from "@ty-plus/ui";
import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogListing } from "../../../lib/catalog/types";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const note = css({ fontSize: "sm", color: "text.muted", margin: 0 });
const links = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5rem",
	listStyle: "none",
	margin: 0,
	padding: 0,
	overflowWrap: "anywhere",
});

export function ListingPanel({ listing }: { listing: CatalogListing }) {
	const { t } = useTranslation("web");
	const targets = new Map<string, string[]>();
	for (const target of listing.targets) {
		if (target.url === listing.canonicalUrl) continue;
		const labels = targets.get(target.url) ?? [];
		if (target.label && !labels.includes(target.label))
			labels.push(target.label);
		targets.set(target.url, labels);
	}
	const releases = /(?:^|\/)releases(?:\/|$)/i.test(
		new URL(listing.canonicalUrl).pathname,
	);
	return (
		<div className={stack({ gap: 2, align: "stretch" })}>
			<Button
				as="a"
				href={listing.canonicalUrl}
				variant="primary"
				uiSize="touch"
				fullWidth
				end={<ArrowUpRight aria-hidden />}
				rel="noopener noreferrer"
			>
				{t(
					releases
						? "catalog.listing.openReleases"
						: "catalog.listing.openPage",
				)}
			</Button>
			<div>
				<Badge tone={listing.relation === "author" ? "accent" : "neutral"}>
					{t(`catalog.listing.relation.${listing.relation}`)}
				</Badge>
			</div>
			<p className={note}>
				{t(
					listing.relation === "third-party"
						? "catalog.listing.thirdPartyNote"
						: "catalog.listing.authorNote",
				)}
			</p>
			{targets.size > 0 ? (
				<ul className={links}>
					{[...targets].map(([url, labels]) => (
						<li key={url}>
							<a className={s.accentLink} href={url} rel="noopener noreferrer">
								{labels.join(" · ") || url}
							</a>
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}
