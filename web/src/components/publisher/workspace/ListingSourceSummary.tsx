import { useTranslation } from "react-i18next";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { pageHeading } from "./page";

export function ListingDetailsHeading({
	relation,
}: {
	relation?: "author" | "third-party";
}) {
	const { t } = useTranslation("web");
	return (
		<div className={stack({ gap: 2, align: "stretch" })}>
			<h1 className={pageHeading}>
				{t(
					relation === "third-party"
						? "dashboard.workspace.introduceTitle"
						: "dashboard.listing.title",
				)}
			</h1>
			<p className={s.body}>{t("dashboard.listing.lead")}</p>
		</div>
	);
}

export function ListingSourceReadback({
	canonicalUrl,
	originalAuthor,
	platforms,
}: {
	canonicalUrl: string;
	originalAuthor: string;
	platforms: string;
}) {
	const { t } = useTranslation("web");
	return (
		<div className={stack({ gap: 1 })}>
			<p className={s.muted}>
				{t("dashboard.listing.canonicalUrlLabel")}: {canonicalUrl}
			</p>
			<p className={s.muted}>
				{t("dashboard.listing.originalAuthorLabel")}: {originalAuthor}
			</p>
			<p className={s.muted}>
				{t("dashboard.form.platformsLabel")}: {platforms}
			</p>
			<p className={s.muted}>{t("dashboard.listing.lookupNone")}</p>
		</div>
	);
}
