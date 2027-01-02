import type { ListingLookupResponse } from "@ty-plus/catalog";
import { Button, Checkbox, fieldErrorClass, Notice } from "@ty-plus/ui";
import { Trans, useTranslation } from "react-i18next";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";

export function ListingEditActions({
	canLookup,
	lookupPending,
	lookupError,
	lookup,
	runLookup,
	agree,
	setAgree,
	agreeError,
	pending,
}: {
	canLookup: boolean;
	lookupPending: boolean;
	lookupError: string | null;
	lookup: ListingLookupResponse | null;
	runLookup: () => Promise<void>;
	agree: boolean;
	setAgree: (value: boolean) => void;
	agreeError?: string;
	pending: boolean;
}) {
	const { t } = useTranslation("web");
	return (
		<>
			<div className={stack({ gap: 1 })}>
				<div>
					<Button
						type="button"
						variant="secondary"
						onClick={() => void runLookup()}
						disabled={lookupPending || !canLookup}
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
				{lookup ? (
					lookup.matches.length === 0 ? (
						<p className={s.muted}>{t("dashboard.listing.lookupNone")}</p>
					) : (
						<Notice tone="warning">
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
					)
				) : null}
			</div>
			<div className={stack({ gap: 1 })}>
				<Checkbox
					label={t("dashboard.form.agreeLabel")}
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
				{agreeError ? (
					<span className={fieldErrorClass}>{agreeError}</span>
				) : null}
			</div>
			<div>
				<Button type="submit" variant="primary" disabled={pending}>
					{t(pending ? "dashboard.listing.saving" : "dashboard.listing.save")}
				</Button>
			</div>
		</>
	);
}
