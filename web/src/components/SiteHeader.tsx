import { Link, useRouterState, useSearch } from "@tanstack/react-router";
import { Button, cx, IconButton, ListSelect } from "@ty-plus/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	setWebLocale,
	WEB_LOCALES,
	type WebLocale,
	webLocaleName,
} from "../i18n";
import { authClient } from "../lib/api/auth";
import { parseCatalogRouteSearch } from "../lib/catalog/presentation/search";
import { NAV_LINKS } from "../lib/site";
import { CatalogSearch } from "./CatalogSearch";
import { SiteLogo } from "./SiteMark";

const MENU_ID = "site-menu";

const header = css({
	position: "sticky",
	top: 0,
	zIndex: "var(--ty-z-header)",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
	backgroundColor: "surface.panel",
	// Measurement pass: render the menu inline, unstyled, for one frame.
	"&.is-measuring, &.is-measuring *": { transition: "none" },
	"&.is-measuring [data-header-inner], &.is-wide [data-header-inner]": {
		flexWrap: "nowrap",
	},
	"&.is-wide [data-site-nav], &.is-measuring [data-site-nav]": {
		flex: "1 0 auto",
		marginInlineStart: "1rem",
	},
	"&.is-wide [data-site-menu], &.is-measuring [data-site-menu]": {
		flex: "1 0 auto",
	},
	"&.is-wide [data-panel-link], &.is-measuring [data-panel-link]": {
		marginInlineStart: "auto",
	},
	"&.is-wide [data-header-search], &.is-measuring [data-header-search]": {
		marginInlineStart: "2rem",
	},
	"&[data-home].is-wide [data-site-nav], &[data-home].is-measuring [data-site-nav]":
		{
			marginInlineStart: "2rem",
		},
	"&.is-measuring [data-collapsed-only], &.is-wide [data-collapsed-only]": {
		display: "none",
	},
	"&.is-measuring [data-header-search]": {
		display: "block",
		order: 0,
		flex: "1 1 16rem",
	},
	"&:not(.is-wide):not(.is-measuring) [data-header-search]": {
		display: "none",
	},
	"&:not(.is-wide):not(.is-measuring) [data-header-search][data-catalog]": {
		display: "block",
		order: 3,
		flexBasis: "100%",
		maxWidth: "none",
		paddingBlockEnd: "0.75rem",
	},
	"&:not(.is-wide):not(.is-measuring) [data-site-nav]": {
		order: 1,
		marginInlineStart: 0,
	},
	"&:not(.is-wide):not(.is-measuring) [data-publisher]": {
		marginInlineStart: "auto",
	},
	"&[data-catalog]:not(.is-wide) [data-site-menu]": {
		insetBlockStart: "7rem",
		maxBlockSize: "calc(100dvh - 8rem)",
	},
	"&.is-measuring [data-site-menu]": {
		position: "static",
		display: "flex",
		flexDirection: "row",
		alignItems: "center",
		gap: "1.5rem",
		inlineSize: "auto",
		maxInlineSize: "none",
		blockSize: "auto",
		maxBlockSize: "none",
		overflow: "visible",
		margin: 0,
		padding: 0,
		borderWidth: 0,
		borderStyle: "none",
		backgroundColor: "transparent",
		boxShadow: "none",
	},
	"&.is-measuring [data-menu-button]": {
		display: "none",
	},
	// Wide layout: inline navigation, hide the collapsed trigger.
	"&.is-wide [data-menu-button]": { display: "none" },
	"&.is-wide [data-site-menu]": {
		position: "static",
		display: "flex",
		flexDirection: "row",
		alignItems: "center",
		gap: "1.5rem",
		inlineSize: "auto",
		maxInlineSize: "none",
		blockSize: "auto",
		maxBlockSize: "none",
		overflow: "visible",
		margin: 0,
		padding: 0,
		borderWidth: 0,
		borderStyle: "none",
		backgroundColor: "transparent",
		boxShadow: "none",
	},
	"&.is-wide [data-site-menu]::backdrop": { display: "none" },
});

const headerInner = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "1rem",
	minHeight: { base: "3.5rem", md: "4rem" },
	width: "calc(100% - 2rem)",
	maxWidth: "75rem",
	marginInline: "auto",
});

const nav = css({
	display: "flex",
	alignItems: "center",
	gap: "0.25rem",
	marginInlineStart: "auto",
});

const headerSearch = css({
	flex: "1 1 16rem",
	minWidth: "10rem",
	maxWidth: "26.5625rem",
});

const menuListBase = css({
	listStyle: "none",
	margin: 0,
	padding: 0,
	display: "flex",
	flexDirection: "column",
	gap: "0.125rem",
});

const menuLink = css({
	display: "flex",
	minWidth: "max-content",
	alignItems: "center",
	paddingBlock: "0.5rem",
	borderRadius: "shell-sm",
	fontSize: "sm",
	fontWeight: "medium",
	color: "text.muted",
	textDecoration: "none",
	_hover: { color: "text.primary", backgroundColor: "interactive.hover" },
	'&[aria-current="page"]': {
		color: "text.primary",
		backgroundColor: "interactive.hover",
	},
});

// Collapsed popover: fixed under the header, anchored top-right.
const menuPopover = css({
	position: "fixed",
	insetBlockStart: "4.5rem",
	// The UA [popover]:popover-open rule sets `inset: 0`, leaving a definite
	// inline-start inset that wins over insetInlineEnd once a width is set
	// (LTR over-constraint ignores the end inset). Reset it to `auto`.
	insetInlineStart: "auto",
	insetInlineEnd: "1.25rem",
	inlineSize: "min(80dvw, 20rem)",
	maxInlineSize: "calc(100dvw - 2.5rem)",
	blockSize: "fit-content",
	maxBlockSize: "calc(100dvh - 6rem)",
	overflow: "auto",
	padding: "0.5rem",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.strong",
	backgroundColor: "surface.dialog",
	boxShadow: "control-panel",
	// Author display would beat the UA [popover]:not(:popover-open) rule.
	"&:not(:popover-open)": { display: "none" },
});

/**
 * Responsive site navigation.
 *
 * Follows modern-web-guidance `navbar`: one semantic <nav> at every size.
 * The collapsed layout is a native popover anchored to the menu button;
 * the wide layout is an inline list. Layout is decided by measuring whether
 * the inline row actually fits — no hard-coded breakpoint.
 */
export function SiteHeader() {
	const { t, i18n: activeI18n } = useTranslation("web");
	const headerRef = useRef<HTMLElement | null>(null);
	const innerRef = useRef<HTMLDivElement | null>(null);
	const menuRef = useRef<HTMLUListElement | null>(null);
	const reopenRef = useRef(false);
	const [isWide, setIsWide] = useState(false);
	const [signedIn, setSignedIn] = useState(false);
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const locationHref = useRouterState({ select: (s) => s.location.href });
	const rawSearch = useSearch({ strict: false });
	const onCatalog = pathname === "/catalog" || pathname === "/catalog/";
	const showCatalogSearch = onCatalog || pathname.startsWith("/catalog/");
	const catalogSearch = onCatalog ? parseCatalogRouteSearch(rawSearch) : {};

	useEffect(() => {
		let live = true;
		if (pathname !== "/dashboard" && pathname !== "/dashboard/") {
			void authClient.getSession().then(
				(principal) => {
					if (live) setSignedIn(Boolean(principal));
				},
				() => {
					if (live) setSignedIn(false);
				},
			);
		}
		return () => {
			live = false;
		};
	}, [pathname]);

	// Client-side navigation must dismiss the collapsed popover — an open
	// menu left over the destination page is a dead end for pointer users.
	// `locationHref` covers query-only navigations (e.g. clearing ?q=) that
	// leave `pathname` unchanged, and is the trigger, not a value the
	// effect reads. The saved reopen flag is cleared too, so a later
	// widen/narrow cycle cannot resurrect the dismissed menu.
	// biome-ignore lint/correctness/useExhaustiveDependencies: locationHref is the intended trigger
	useEffect(() => {
		const menu = menuRef.current;
		reopenRef.current = false;
		if (menu?.matches(":popover-open")) menu.hidePopover();
	}, [locationHref]);

	// Sync popover presentation with the measured layout. Removing the
	// attribute closes an open popover; re-adding it does not reopen, so a
	// menu that was open before widening is reopened after narrowing.
	useEffect(() => {
		const menu = menuRef.current;
		if (!menu || isWide) return;
		if (reopenRef.current) {
			reopenRef.current = false;
			menu.showPopover?.();
		}
	}, [isWide]);

	useEffect(() => {
		const header = headerRef.current;
		const inner = innerRef.current;
		const menu = menuRef.current;
		if (!header || !inner || !menu) return;

		let raf = 0;

		const measure = () => {
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => {
				// An open popover lives in the top layer, so it never
				// contributes to the header's scrollWidth. Hide it for one
				// frame so the inline row can be measured naturally, then
				// restore the open state before paint.
				const wasOpen = menu.matches(":popover-open");
				if (wasOpen) menu.hidePopover();

				// Render the row inline (button hidden, menu in flow) for one
				// frame to measure the natural width, then decide.
				header.classList.add("is-measuring");
				const fits = inner.scrollWidth <= inner.clientWidth;
				header.classList.remove("is-measuring");

				if (wasOpen) menu.showPopover();

				// Widening while the popover is open: remember to reopen it
				// when the layout narrows again. Kept outside the state
				// updater so the updater stays pure.
				if (fits && wasOpen) {
					reopenRef.current = true;
				}
				setIsWide(fits);
			});
		};

		const observer = new ResizeObserver(measure);
		observer.observe(header);
		observer.observe(inner);
		observer.observe(menu);
		const mutations = new MutationObserver(measure);
		mutations.observe(inner, {
			childList: true,
			subtree: true,
			characterData: true,
		});
		// Re-measure once web fonts finish loading.
		document.fonts?.ready.then(measure).catch(() => {});
		measure();

		return () => {
			cancelAnimationFrame(raf);
			observer.disconnect();
			mutations.disconnect();
		};
	}, []);

	return (
		<header
			ref={headerRef}
			className={cx(header, isWide ? "is-wide" : "is-collapsed")}
			data-catalog={showCatalogSearch ? "" : undefined}
			data-home={pathname === "/" ? "" : undefined}
		>
			<div ref={innerRef} data-header-inner className={headerInner}>
				<SiteLogo />
				{pathname !== "/" ? (
					<div
						className={headerSearch}
						data-header-search
						data-catalog={showCatalogSearch ? "" : undefined}
					>
						<CatalogSearch search={catalogSearch} />
					</div>
				) : null}
				<nav className={nav} data-site-nav aria-label={t("chrome:nav.primary")}>
					<IconButton
						data-menu-button
						size="lg"
						aria-label={t("chrome:nav.menu")}
						aria-controls={MENU_ID}
						popoverTarget={MENU_ID}
						popoverTargetAction="toggle"
					>
						<svg
							viewBox="0 0 16 16"
							aria-hidden="true"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeLinecap="round"
							className={css({ inlineSize: "1rem", blockSize: "1rem" })}
						>
							<path d="M2 4.5h12M2 8h12M2 11.5h12" />
						</svg>
					</IconButton>

					<ul
						ref={menuRef}
						id={MENU_ID}
						data-site-menu
						className={cx(menuListBase, !isWide && menuPopover)}
						popover={isWide ? undefined : "auto"}
					>
						{NAV_LINKS.map((link) => (
							<li
								key={link.to}
								data-collapsed-only={"collapsedOnly" in link ? "" : undefined}
							>
								<Link
									to={link.to}
									className={menuLink}
									aria-current={pathname === link.to ? "page" : undefined}
								>
									{t(link.labelKey)}
								</Link>
							</li>
						))}
						{pathname !== "/" && !showCatalogSearch ? (
							<li data-collapsed-only>
								<CatalogSearch />
							</li>
						) : null}
						<li data-panel-link>
							<Link to="/download" className={menuLink}>
								{t("chrome:nav.panel")}
							</Link>
						</li>
						<li>
							<div className={css({ inlineSize: "7rem" })}>
								<ListSelect
									aria-label={t("chrome:languageLabel")}
									uiSize="sm"
									value={activeI18n.language}
									onChange={(value) => setWebLocale(value as WebLocale)}
									options={WEB_LOCALES.map((locale) => ({
										value: locale,
										label: webLocaleName(locale),
									}))}
								/>
							</div>
						</li>
					</ul>
				</nav>
				<div data-publisher>
					<Button as={Link} to="/dashboard" variant="secondary" uiSize="lg">
						{t(signedIn ? "chrome:nav.dashboard" : "chrome:nav.publishers")}
					</Button>
				</div>
			</div>
		</header>
	);
}
