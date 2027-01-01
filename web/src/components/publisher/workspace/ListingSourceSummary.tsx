import { Notice } from "@ty-plus/ui";
import { CircleCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { pageHeading } from "./page";

const heading = css({ marginBlockEnd: "1.5rem" });
const readback = css({ minWidth: 0, overflowWrap: "anywhere", fontSize: "sm" });

export function ListingDetailsHeading({
	relation,
}: {
	relation?: "author" | "third-party";
}) {
	const { t } = useTranslation("web");
	return (
		<div className={`${heading} ${stack({ gap: 2, align: "stretch" })}`}>
			<h1 className={pageHeading}>
				{t(
					relation === "third-party"
						? "dashboard.workspace.introduceTitle"
						: "dashboard.listing.title",
				)}
			</h1>
			<p className={s.body}>
				{t(
					relation === "third-party"
						? "dashboard.listing.newSourceHelp"
						: "dashboard.listing.lead",
				)}
			</p>
		</div>
	);
}

export function ListingSourceReadback({
	canonicalUrl,
	originalAuthor,
}: {
	canonicalUrl: string;
	originalAuthor: string;
}) {
	const { t } = useTranslation("web");
	return (
		<div className={`${readback} ${stack({ gap: 1 })}`}>
			<p className={s.muted}>
				{t("dashboard.listing.canonicalUrlLabel")}: {canonicalUrl}
			</p>
			<p className={s.muted}>
				{t("dashboard.listing.originalAuthorLabel")}: {originalAuthor}
			</p>
			<Notice tone="success" role="status">
				<div className={cluster({ gap: 1 })}>
					<CircleCheck aria-hidden size={16} />
					{t("dashboard.listing.lookupNone")}
				</div>
			</Notice>
		</div>
	);
}
