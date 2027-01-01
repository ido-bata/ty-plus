import { cx } from "@ty-plus/ui";
import { Trans, useTranslation } from "react-i18next";
import { SITE } from "../../lib/site";
import { container, section, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { SiteMain } from "../SiteMain";

export interface PolicySection {
	titleKey: string;
	bodyKey: string;
}

/**
 * Shared numbered-link set offered to every policy body through Trans:
 * indices 1-3 are the internal policy routes, 4 is GitHub Issues, 5 the
 * repository. Each anchor carries translated fallback text so the element
 * is never empty for static analysis; <Trans> replaces the children with
 * the message's own link wording at render time. Plain anchors are used on
 * purpose: prose links must render inside components that unit tests mount
 * without a router context. Translators must preserve the numbered
 * placeholders (i18n-placeholders enforces it).
 */

/**
 * Minimal public policy page: title + lead + numbered sections whose bodies
 * may embed the shared numbered links via <Trans>. Used by /terms, /privacy and
 * /submission so layout and link wiring stay in one place.
 */
export function PolicyPage({
	titleKey,
	leadKey,
	sections,
}: {
	titleKey: string;
	leadKey: string;
	sections: readonly PolicySection[];
}) {
	const { t } = useTranslation("web");
	const bodyLinks = {
		1: (
			<a className={s.link} href="/terms">
				{t("policies.nav.terms")}
			</a>
		),
		2: (
			<a className={s.link} href="/privacy">
				{t("policies.nav.privacy")}
			</a>
		),
		3: (
			<a className={s.link} href="/submission">
				{t("policies.nav.submission")}
			</a>
		),
		4: (
			<a className={s.link} href={SITE.issues}>
				{t("policies.links.issues")}
			</a>
		),
		5: (
			<a className={s.link} href={SITE.repo}>
				{t("policies.links.repository")}
			</a>
		),
	} as const;
	return (
		<SiteMain>
			<header
				className={cx(
					container({ size: "content" }),
					section({ variant: "prose" }),
				)}
			>
				<h1 className={s.h1}>{t(titleKey)}</h1>
				<p className={s.lead}>{t(leadKey)}</p>
			</header>
			{sections.map((sec, index) => {
				const headingId = `policy-section-${index}`;
				return (
					<section
						key={sec.titleKey}
						className={cx(
							container({ size: "content" }),
							section({ variant: "prose" }),
						)}
						aria-labelledby={headingId}
					>
						<div className={stack({ gap: 2 })}>
							<h2 className={s.h2} id={headingId}>
								{t(sec.titleKey)}
							</h2>
							<p className={s.body}>
								<Trans i18nKey={sec.bodyKey} ns="web" components={bodyLinks} />
							</p>
						</div>
					</section>
				);
			})}
		</SiteMain>
	);
}
