import { Button, Checkbox, Notice } from "@ty-plus/ui";
import { Check } from "lucide-react";
import type { ComponentProps, FormEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { ListingPreview } from "./ListingPreview";
import { pageHeading } from "./page";

const page = css({
	paddingBlock: "2rem 5rem",
	minHeight: "calc(100dvh - 11.5rem)",
});
const previews = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		md: "repeat(2, minmax(0, 1fr))",
	},
	gap: "1rem",
});
const panel = css({
	minWidth: 0,
	padding: "1rem",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	borderRadius: "surface-card",
});
const caption = css({ color: "text.muted", fontSize: "sm", margin: 0 });
const facts = css({ minWidth: 0, overflowWrap: "anywhere" });
const verified = css({ color: "status.success", flexShrink: 0 });

export function ListingPreviewStep({
	form,
	thirdParty,
	agree,
	setAgree,
	pending,
	onSubmit,
	onBack,
	error,
	fieldError,
}: {
	form: ComponentProps<typeof ListingPreview>;
	thirdParty: boolean;
	agree: boolean;
	setAgree: (value: boolean) => void;
	pending: boolean;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
	onBack: () => void;
	error: string | null;
	fieldError?: string;
}) {
	const { t } = useTranslation("web");
	return (
		<div className={page}>
			<form
				className={stack({ gap: 3, align: "stretch" })}
				onSubmit={onSubmit}
				aria-label={t("dashboard.listing.formLabel")}
			>
				<h1 className={pageHeading}>{t("dashboard.workspace.previewTitle")}</h1>
				<p className={s.muted}>{t("dashboard.workspace.previewLead")}</p>
				<div className={previews}>
					<div className={`${panel} ${stack({ gap: 1, align: "stretch" })}`}>
						<p className={caption}>{t("dashboard.listing.creatorPreview")}</p>
						<ListingPreview {...form} />
					</div>
					<div className={`${panel} ${stack({ gap: 1, align: "stretch" })}`}>
						<p className={caption}>{t("dashboard.listing.publicPreview")}</p>
						<ListingPreview {...form} />
					</div>
				</div>
				{thirdParty ? (
					<div className={`${facts} ${cluster({ gap: 3 })}`}>
						<span className={cluster({ gap: 1 })}>
							<Check aria-hidden size={14} className={verified} />
							{t("dashboard.workspace.sourceOnly")}
						</span>
						<span className={cluster({ gap: 1 })}>
							<Check aria-hidden size={14} className={verified} />
							{t("dashboard.listing.originalAuthorLabel")}:{" "}
							{form.originalAuthor}
						</span>
						<span className={cluster({ gap: 1 })}>
							<Check aria-hidden size={14} className={verified} />
							{t("dashboard.workspace.presenter", {
								name:
									form.presenterName || t("dashboard.workspace.unspecified"),
							})}
						</span>
					</div>
				) : null}
				<div className={cluster({ gap: 2, justify: "between" })}>
					<Checkbox
						label={t("dashboard.listing.introConsent")}
						uiSize="touch"
						checked={agree}
						disabled={pending}
						onChange={(event) => setAgree(event.target.checked)}
					/>
					<div className={cluster({ gap: 2 })}>
						<Button
							type="button"
							variant="ghost"
							uiSize="lg"
							onClick={onBack}
							disabled={pending}
						>
							{t("dashboard.workspace.editBack")}
						</Button>
						<Button
							type="submit"
							variant="primary"
							uiSize="lg"
							disabled={!agree || pending}
						>
							{t(
								pending
									? "dashboard.listing.submitting"
									: "dashboard.listing.submit",
							)}
						</Button>
					</div>
				</div>
				<p className={caption}>
					<Trans
						i18nKey="dashboard.form.agreeHint"
						ns="web"
						components={{
							// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
							1: <a className={s.link} href="/submission" />,
							// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
							2: <a className={s.link} href="/terms" />,
						}}
					/>
				</p>
				{error ? (
					<Notice tone="error" role="alert">
						{error}
					</Notice>
				) : null}
				{fieldError ? (
					<Notice tone="error" role="alert">
						{fieldError}
					</Notice>
				) : null}
			</form>
		</div>
	);
}
