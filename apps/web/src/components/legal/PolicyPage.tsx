import { cx } from "@ty-plus/ui";
import { Trans, useTranslation } from "react-i18next";
import { SITE } from "../../lib/site";
import { container, section, stack } from "../../styles/layout";
import * as s from "../../styles/site";

export interface PolicySection {
	titleKey: string;
	bodyKey: string;
}

/**
 * Shared numbered-link set offered to every policy body through Trans:
 * indices 1-3 are the internal policy routes, 4 is GitHub Issues, 5 the
 * repository. Plain anchors are used on purpose: prose links must render
 * inside components that unit tests mount without a router context.
 * Translators must preserve the numbered placeholders
 * (i18n-placeholders enforces it).
 */
const BODY_LINKS = {
	// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
	1: <a className={s.link} href="/terms" />,
	// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
	2: <a className={s.link} href="/privacy" />,
	// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
	3: <a className={s.link} href="/submission" />,
	// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
	4: <a className={s.link} href={SITE.issues} />,
	// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
	5: <a className={s.link} href={SITE.repo} />,
} as const;

/**
 * Minimal public policy page: title + lead + numbered sections whose bodies
 * may embed the shared BODY_LINKS via <Trans>. Used by /terms, /privacy and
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
	return (
		<main>
			<header
				className={cx(
					container({ size: "content" }),
					section({ variant: "prose" }),
				)}
			>
				<h1 className={s.h1}>{t(titleKey)}</h1>
				<p className={s.lead}>{t(leadKey)}</p>
			</header>
			{sections.map((sec) => (
				<section
					key={sec.titleKey}
					className={cx(
						container({ size: "content" }),
						section({ variant: "prose" }),
					)}
					aria-labelledby={sec.titleKey}
				>
					<div className={stack({ gap: 2 })}>
						<h2 className={s.h2} id={sec.titleKey}>
							{t(sec.titleKey)}
						</h2>
						<p className={s.body}>
							<Trans i18nKey={sec.bodyKey} ns="web" components={BODY_LINKS} />
						</p>
					</div>
				</section>
			))}
		</main>
	);
}
