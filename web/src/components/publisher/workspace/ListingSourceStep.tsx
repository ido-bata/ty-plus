import type { ListingLookupResponse } from "@ty-plus/catalog";
import { Button, Input, Notice, Surface } from "@ty-plus/ui";
import { CircleCheck, Link2, SearchCheck, X } from "lucide-react";
import type { ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { Breadcrumb } from "../../Breadcrumb";
import { EntryShare } from "../../catalog/acquisition/EntryShare";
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
		md: "repeat(2, minmax(0, 1fr))",
	},
	gap: "0.75rem",
});
const canonical = css({ maxWidth: "27.5rem" });
const share = css({ width: "12.5rem", maxWidth: "100%" });
const outcome = css({
	minWidth: 0,
	paddingBlock: "0.5rem",
	display: "grid",
	gap: "0.75rem",
	alignContent: "start",
});
const outcomeHeading = css({
	fontSize: "text-md",
	fontWeight: "medium",
	margin: 0,
});
const existingHeading = css({ color: "text.muted" });
const newHeading = css({ color: "status.success" });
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
				<Surface variant="raised" padding="md">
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
											{match.status === "published" ? (
												<a
													className={s.link}
													href={`/catalog/${encodeURIComponent(match.contentId)}`}
												>
													{match.title ?? match.contentId}
												</a>
											) : (
												(match.title ?? match.contentId)
											)}
											{match.manageable
												? ` — ${t("dashboard.listing.lookupManageable")}`
												: ""}
											{match.status === "published" ? (
												<div className={share}>
													<EntryShare
														contentId={match.contentId}
														title={match.title}
													/>
												</div>
											) : null}
										</li>
									))}
								</ul>
							</Notice>
						) : null}
					</div>
				</Surface>
				{relation === "third-party" ? (
					<>
						<section className={stack({ gap: 2, align: "stretch" })}>
							<h2 className={`${s.h3} ${cluster({ gap: 1 })}`}>
								<SearchCheck aria-hidden size={18} />
								{t("dashboard.listing.lookupButton")}
							</h2>
							<div className={fields}>
								<Surface variant="raised" padding="md">
									<div className={outcome}>
										<h3
											className={`${outcomeHeading} ${existingHeading} ${cluster({ gap: 1 })}`}
										>
											<Link2 aria-hidden size={16} />
											{t("dashboard.listing.existingHeading")}
										</h3>
										<p className={s.body}>
											{t("dashboard.listing.duplicateHelp")}
										</p>
									</div>
								</Surface>
								<Surface variant="raised" padding="md">
									<div className={outcome}>
										<h3
											className={`${outcomeHeading} ${newHeading} ${cluster({ gap: 1 })}`}
										>
											<CircleCheck aria-hidden size={16} />
											{t("dashboard.listing.newHeading")}
										</h3>
										<p className={s.body}>
											{t("dashboard.listing.newSourceHelp")}
										</p>
									</div>
								</Surface>
							</div>
						</section>
						<Notice tone="error">
							<div className={cluster({ gap: 1 })}>
								<X aria-hidden size={16} />
								{t("dashboard.listing.sourceNote")}
							</div>
						</Notice>
					</>
				) : null}
			</div>
		</div>
	);
}
