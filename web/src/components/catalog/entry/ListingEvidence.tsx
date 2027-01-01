import { Surface } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogListing } from "../../../lib/catalog/types";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const heading = css({ fontSize: "md", fontWeight: "medium", margin: 0 });
const evidence = css({ minWidth: 0, overflowWrap: "anywhere" });

export function ListingEvidence({ listing }: { listing: CatalogListing }) {
	const { t } = useTranslation("web");
	const presenterUrl =
		listing.presenterUrl &&
		listing.presenterUrl !== listing.canonicalUrl &&
		!listing.targets.some((target) => target.url === listing.presenterUrl)
			? listing.presenterUrl
			: undefined;
	const scope = [
		listing.licenseScope?.appliesToSource
			? t("catalog.listing.licenseSource")
			: null,
		listing.licenseScope?.appliesToBinary
			? t("catalog.listing.licenseBinary")
			: null,
	].filter(Boolean);
	const targets = new Map<string, CatalogListing["targets"][number]>();
	for (const target of listing.targets) {
		if (!target.label && !target.environment && !target.installNotes) continue;
		const key = JSON.stringify([
			target.url,
			target.label,
			target.environment,
			target.installNotes,
		]);
		targets.set(key, target);
	}
	return (
		<div className={`${evidence} ${stack({ gap: 2, align: "stretch" })}`}>
			{listing.presenterName ? (
				<p className={s.catalogMetadata}>
					{`${t("dashboard.listing.presenterNameLabel")}: `}
					{presenterUrl ? (
						<a
							href={presenterUrl}
							className={s.accentLink}
							rel="noopener noreferrer"
						>
							{listing.presenterName}
						</a>
					) : (
						listing.presenterName
					)}
				</p>
			) : null}
			{listing.purpose ? <p className={s.body}>{listing.purpose}</p> : null}
			{listing.supportedVersions || targets.size ? (
				<Surface variant="raised" padding="md">
					<section className={stack({ gap: 1, align: "stretch" })}>
						<h2 className={heading}>{t("catalog.detail.compatibility")}</h2>
						{listing.supportedVersions ? (
							<p className={s.catalogMetadata}>
								{t("catalog.listing.supportedVersions", {
									versions: listing.supportedVersions,
								})}
							</p>
						) : null}
						{[...targets].map(([key, target]) => (
							<div className={stack({ gap: 1 })} key={key}>
								{target.label ? (
									<p className={s.catalogMetadata}>{target.label}</p>
								) : null}
								{target.environment ? (
									<p className={s.catalogMetadata}>{target.environment}</p>
								) : null}
								{target.installNotes ? (
									<p className={s.catalogMetadata}>{target.installNotes}</p>
								) : null}
							</div>
						))}
					</section>
				</Surface>
			) : null}
			{scope.length ? (
				<p className={s.catalogMetadata}>
					{t("catalog.listing.licenseScope", { scope: scope.join(", ") })}
				</p>
			) : null}
		</div>
	);
}
