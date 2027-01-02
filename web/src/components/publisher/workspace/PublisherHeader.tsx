import { Link } from "@tanstack/react-router";
import type { CreatorPrincipal } from "@ty-plus/catalog";
import { Button, ListSelect } from "@ty-plus/ui";
import { ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	setWebLocale,
	WEB_LOCALES,
	type WebLocale,
	webLocaleName,
} from "../../../i18n";
import type { AuthClient } from "../../../lib/api/auth";
import { webFrame } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { SiteLogo } from "../../SiteMark";
import { AccountBar } from "../AccountBar";
import type { Destination, View } from "../navigation";

const bar = css({
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
	backgroundColor: "surface.panel",
});
const inner = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "0.75rem 1.5rem",
	minHeight: "4rem",
	paddingBlock: "0.5rem",
});
const navigation = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "1rem",
	flex: "1 1 auto",
});
const publicLink = css({
	display: "inline-flex",
	alignItems: "center",
	gap: "0.25rem",
	whiteSpace: "nowrap",
});
const language = css({ width: "7rem" });

export function PublisherHeader({
	principal,
	auth,
	onSignedOut,
	view,
	go,
}: {
	principal: CreatorPrincipal;
	auth: AuthClient;
	onSignedOut: () => void;
	view: View;
	go: (next: Destination) => void;
}) {
	const { t, i18n } = useTranslation("web");
	return (
		<header className={bar}>
			<div className={`${webFrame} ${inner}`}>
				<SiteLogo />
				<nav className={navigation} aria-label={t("chrome:nav.primary")}>
					<Button
						type="button"
						variant={
							view === "packages" || view === "manage" ? "secondary" : "ghost"
						}
						onClick={() => go({ view: "packages" })}
					>
						{t("dashboard.packages.title")}
					</Button>
					{view === "manage" ? (
						<Button
							type="button"
							variant="ghost"
							onClick={() => go({ view: "new" })}
						>
							{t("dashboard.workspace.newSubmission")}
						</Button>
					) : null}
					<Link className={s.link} to="/catalog">
						<span className={publicLink}>
							{t("dashboard.workspace.publicTools")}
							<ArrowUpRight aria-hidden size={14} />
						</span>
					</Link>
					<Link className={s.link} to="/docs">
						{t("chrome:navLinks.docs")}
					</Link>
					<Link className={s.link} to="/support">
						{t("chrome:navLinks.support")}
					</Link>
				</nav>
				<div className={language}>
					<ListSelect
						aria-label={t("chrome:languageLabel")}
						uiSize="sm"
						value={i18n.language}
						onChange={(value) => setWebLocale(value as WebLocale)}
						options={WEB_LOCALES.map((locale) => ({
							value: locale,
							label: webLocaleName(locale),
						}))}
					/>
				</div>
				<AccountBar
					principal={principal}
					auth={auth}
					onSignedOut={onSignedOut}
				/>
			</div>
		</header>
	);
}
