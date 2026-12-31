import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogEntry, CatalogWorkLink } from "../../../lib/catalog/types";
import { xPostIntents } from "../../../lib/catalog/work-links";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

const note = css({
	fontSize: "sm",
	color: "text.muted",
	margin: 0,
});

const linkList = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.375rem",
	margin: 0,
	padding: 0,
	listStyle: "none",
});

const linkRow = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "baseline",
	gap: "0.5rem",
});

const intentLinks = css({
	display: "inline-flex",
	gap: "0.75rem",
	fontSize: "xs",
});

const PROVIDER_LABELS: Record<CatalogWorkLink["provider"], string> = {
	x: "X",
	bluesky: "Bluesky",
	github: "GitHub",
};

/**
 * The author's own SNS surface of a catalog work (Issue #1190): one
 * profile link plus announcement posts, already filtered server-side
 * (author-relation only, version-matched, account-consistent). Rendered
 * inside the acquisition panel so hosted works show it next to the
 * download action and listings next to their declared targets.
 */
export function WorkLinks({ entry }: { entry: CatalogEntry }) {
	const { t } = useTranslation("web");
	const profile = entry.authorProfile;
	const announcements = entry.announcements ?? [];
	if (!profile && announcements.length === 0) return null;

	return (
		<div className={stack({ gap: 1 })} data-work-links>
			{profile ? (
				<p className={note}>
					<a
						className={s.accentLink}
						href={profile.url}
						rel="noopener noreferrer"
					>
						{t("catalog.workLinks.authorProfile", {
							provider: PROVIDER_LABELS[profile.provider],
						})}
					</a>
				</p>
			) : null}
			{announcements.length > 0 ? (
				<>
					<p className={note}>{t("catalog.workLinks.announcements")}</p>
					<ul className={linkList}>
						{announcements.map((link) => {
							const intents =
								link.provider === "x" ? xPostIntents(link.url) : null;
							return (
								<li className={linkRow} key={link.url}>
									<a
										className={s.accentLink}
										href={link.url}
										rel="noopener noreferrer"
									>
										{t("catalog.workLinks.postOn", {
											provider: PROVIDER_LABELS[link.provider],
										})}
									</a>
									{intents ? (
										<span className={intentLinks}>
											<a
												className={s.accentLink}
												href={intents.like}
												rel="noopener noreferrer"
											>
												{t("catalog.workLinks.like")}
											</a>
											<a
												className={s.accentLink}
												href={intents.repost}
												rel="noopener noreferrer"
											>
												{t("catalog.workLinks.repost")}
											</a>
										</span>
									) : null}
								</li>
							);
						})}
					</ul>
				</>
			) : null}
		</div>
	);
}
