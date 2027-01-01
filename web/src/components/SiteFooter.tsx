import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { SITE } from "../lib/site";
import { SiteLogo } from "./SiteMark";

const footer = css({
	marginInline: "auto",
	width: "calc(100% - 2rem)",
	maxWidth: "75rem",
	minHeight: "3.5rem",
	marginTop: "auto",
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "1rem",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
});

const nav = css({
	width: "100%",
	maxWidth: "36.5625rem",
});

const links = css({
	display: "grid",
	gridTemplateColumns: {
		base: "repeat(3, minmax(0, 1fr))",
		md: "repeat(6, auto)",
	},
	width: "100%",
	rowGap: "0.75rem",
	columnGap: "0.75rem",
	justifyContent: "space-between",
	paddingBlock: "0.75rem",
	paddingInline: 0,
	listStyle: "none",
	margin: 0,
});

const link = css({
	fontFamily: "base",
	fontSize: "text-prompt",
	color: "text.muted",
	textDecoration: "none",
	overflowWrap: "anywhere",
	_hover: { textDecoration: "underline" },
	_focusVisible: { textDecoration: "underline" },
});

export function SiteFooter() {
	const { t } = useTranslation("web");
	return (
		<footer className={footer}>
			<SiteLogo />
			<nav className={nav} aria-label={t("chrome:footer.resources")}>
				<ul className={links}>
					<li>
						<Link to="/catalog" className={link}>
							{t("chrome:navLinks.tools")}
						</Link>
					</li>
					<li>
						<Link to="/docs" className={link}>
							{t("chrome:navLinks.docs")}
						</Link>
					</li>
					<li>
						<Link to="/support" className={link}>
							{t("chrome:navLinks.support")}
						</Link>
					</li>
					<li>
						<a href={SITE.repo} className={link}>
							{t("chrome:footer.github")}
						</a>
					</li>
					<li>
						<Link to="/terms" className={link}>
							{t("policies.nav.terms")}
						</Link>
					</li>
					<li>
						<Link to="/privacy" className={link}>
							{t("policies.nav.privacy")}
						</Link>
					</li>
				</ul>
			</nav>
		</footer>
	);
}
