import { Button, Checkbox, Notice } from "@ty-plus/ui";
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

export function ListingPreviewStep({
	form,
	agree,
	setAgree,
	pending,
	onSubmit,
	onBack,
	error,
	fieldError,
}: {
	form: ComponentProps<typeof ListingPreview>;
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
					<div className={stack({ gap: 1, align: "stretch" })}>
						<p className={s.muted}>{t("dashboard.listing.creatorPreview")}</p>
						<ListingPreview {...form} />
					</div>
					<div className={stack({ gap: 1, align: "stretch" })}>
						<p className={s.muted}>{t("dashboard.listing.publicPreview")}</p>
						<ListingPreview {...form} />
					</div>
				</div>
				<Checkbox
					label={t("dashboard.listing.introConsent")}
					checked={agree}
					onChange={(event) => setAgree(event.target.checked)}
				/>
				<p className={s.muted}>
					<Trans
						i18nKey="dashboard.listing.agreeHint"
						ns="web"
						components={{
							// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
							1: <a className={s.link} href="/submission" />,
							// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
							2: <a className={s.link} href="/terms" />,
						}}
					/>
				</p>
				<div className={cluster({ gap: 2 })}>
					<Button
						type="button"
						variant="secondary"
						onClick={onBack}
						disabled={pending}
					>
						{t("dashboard.workspace.editBack")}
					</Button>
					<Button type="submit" variant="primary" disabled={!agree || pending}>
						{t(
							pending
								? "dashboard.listing.submitting"
								: "dashboard.listing.submit",
						)}
					</Button>
				</div>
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
