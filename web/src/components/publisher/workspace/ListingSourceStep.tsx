import type { ListingLookupResponse } from "@ty-plus/catalog";
import { Button, Input, Notice, Surface } from "@ty-plus/ui";
import type { ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { Breadcrumb } from "../../Breadcrumb";
import { pageHeading } from "./page";

const page = css({
	maxWidth: "55rem",
	marginInline: "auto",
	paddingBlock: "2rem 5rem",
	minHeight: "calc(100dvh - 11.5rem)",
});
const fields = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		sm: "repeat(2, minmax(0, 1fr))",
	},
	gap: "0.75rem",
});
const canonical = css({ maxWidth: "27.5rem" });
type SourceKey = "canonicalUrl" | "originalAuthor" | "platforms";

export function ListingSourceStep({
	form,
	errors,
	relation,
	setField,
	lookup,
	lookupPending,
	lookupError,
	runLookup,
	onBack,
}: {
	form: Record<SourceKey, string>;
	errors: Partial<Record<SourceKey, string>>;
	relation?: "author" | "third-party";
	setField: (key: SourceKey) => (event: ChangeEvent<HTMLInputElement>) => void;
	lookup: ListingLookupResponse | null;
	lookupPending: boolean;
	lookupError: string | null;
	runLookup: () => Promise<void>;
	onBack?: () => void;
}) {
	const { t } = useTranslation("web");
	const title = t(
		relation === "third-party"
			? "dashboard.workspace.introduceTitle"
			: "dashboard.listing.title",
	);
	return (
		<div className={page}>
			<div className={stack({ gap: 3, align: "stretch" })}>
				<Breadcrumb
					parent={
						<Button
							type="button"
							variant="link"
							uiSize="content"
							onClick={onBack}
						>
							{t("dashboard.workspace.newSubmission")}
						</Button>
					}
					current={title}
				/>
				<h1 className={pageHeading}>{title}</h1>
				<p className={s.muted}>
					{t(
						relation === "third-party"
							? "dashboard.workspace.introduceLead"
							: "dashboard.listing.lead",
					)}
				</p>
				<Surface variant="default" padding="md">
					<div className={stack({ gap: 3, align: "stretch" })}>
						<h2 className={s.h3}>{t("dashboard.workspace.sourceCheck")}</h2>
						<div className={canonical}>
							<Input
								uiSize="lg"
								label={t("dashboard.listing.canonicalUrlLabel")}
								name="canonicalUrl"
								value={form.canonicalUrl}
								onChange={setField("canonicalUrl")}
								error={errors.canonicalUrl}
							/>
						</div>
						<div className={fields}>
							<Input
								uiSize="lg"
								label={t("dashboard.listing.originalAuthorLabel")}
								name="originalAuthor"
								value={form.originalAuthor}
								onChange={setField("originalAuthor")}
								error={errors.originalAuthor}
							/>
							<Input
								uiSize="lg"
								label={t("dashboard.form.platformsLabel")}
								name="platforms"
								value={form.platforms}
								onChange={setField("platforms")}
								error={errors.platforms}
							/>
						</div>
						<div>
							<Button
								type="button"
								variant="primary"
								uiSize="lg"
								onClick={() => void runLookup()}
								disabled={lookupPending}
							>
								{t(
									lookupPending
										? "dashboard.listing.lookupChecking"
										: "dashboard.listing.lookupButton",
								)}
							</Button>
						</div>
						{lookupError ? (
							<Notice tone="error" role="alert">
								{lookupError}
							</Notice>
						) : null}
						{lookup && lookup.matches.length > 0 ? (
							<Notice tone="warning" role="alert">
								<p>{t("dashboard.listing.lookupFound")}</p>
								<ul>
									{lookup.matches.map((match) => (
										<li key={match.contentId}>
											{match.title ?? match.contentId}
											{match.manageable
												? ` — ${t("dashboard.listing.lookupManageable")}`
												: ""}
										</li>
									))}
								</ul>
							</Notice>
						) : null}
					</div>
				</Surface>
				{relation === "third-party" ? (
					<p className={s.muted}>{t("dashboard.listing.sourceNote")}</p>
				) : null}
			</div>
		</div>
	);
}
