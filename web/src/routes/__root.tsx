import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "../styles/app.css";

import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
} from "@tanstack/react-router";
import { DESIGN_TOKENS_DEFAULTS } from "@ty-plus/ui/tokens/designDefaults";
import { themeVarsToCssBlock } from "@ty-plus/ui/tokens/theme-css";
import { type ReactNode, useEffect } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { applyStoredWebLocale, i18n } from "../i18n";
import { SITE } from "../lib/site";

const themeCss = themeVarsToCssBlock({
	...DESIGN_TOKENS_DEFAULTS,
	"ty-surface-panel": "#1B1B1B",
	"ty-text-primary": "#F2F2F2",
	"ty-text-muted": "#B5B5B5",
	"ty-border-subtle": "#434343",
	"ty-surface-widget": "#303030",
});

const skipLink = css({
	position: "absolute",
	insetBlockStart: "0.5rem",
	insetInlineStart: "0.5rem",
	zIndex: "var(--ty-z-skip-link)",
	padding: "0.5rem 0.75rem",
	borderRadius: "shell-sm",
	backgroundColor: "surface.overlay",
	color: "text.primary",
	fontSize: "sm",
	fontWeight: "medium",
	textDecoration: "none",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.strong",
	translate: "0 -200%",
	_focusVisible: { translate: "0 0" },
});

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			{ title: SITE.name },
			{
				name: "description",
				content: i18n.t("chrome:metaDescription", {
					tagline: i18n.t("chrome:tagline"),
				}),
			},
			{ property: "og:site_name", content: SITE.name },
			{ property: "og:type", content: "website" },
			{ property: "og:url", content: SITE.url },
		],
		links: [
			{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
			{ rel: "apple-touch-icon", href: "/brand/touch.png" },
		],
	}),
	component: RootComponent,
});

function RootComponent() {
	const { t } = useTranslation("web");

	// Prerendered HTML is always English; switch to the stored/browser
	// locale after mount so hydration stays deterministic.
	useEffect(() => {
		applyStoredWebLocale();
	}, []);

	return (
		<I18nextProvider i18n={i18n}>
			<RootDocument>
				<a href="#main" className={skipLink}>
					{t("chrome:skipToContent")}
				</a>
				<SiteHeader />
				<div id="main" tabIndex={-1}>
					<Outlet />
				</div>
				<SiteFooter />
			</RootDocument>
		</I18nextProvider>
	);
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<html lang="en">
			<head>
				<style>{themeCss}</style>
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}
