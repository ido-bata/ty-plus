import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { cx } from "@/styled-system/css";
import { Dashboard } from "../components/publisher/Dashboard";
import { SiteMain } from "../components/SiteMain";
import { i18n } from "../i18n";
import { container, section } from "../styles/layout";
import * as s from "../styles/site";

export const Route = createFileRoute("/dashboard")({
	head: () => ({
		meta: [
			{ title: i18n.t("dashboard.metaTitle", { ns: "web" }) },
			{ name: "robots", content: "noindex" },
			{
				name: "description",
				content: i18n.t("dashboard.metaDescription", { ns: "web" }),
			},
		],
	}),
	component: DashboardPage,
});

function DashboardPage() {
	const { t } = useTranslation("web");
	return (
		<SiteMain>
			<header
				className={cx(
					container({ size: "content" }),
					section({ variant: "prose" }),
				)}
			>
				<h1 className={s.h1}>{t("dashboard.title")}</h1>
				<p className={s.lead}>{t("dashboard.lead")}</p>
			</header>
			<div
				className={cx(
					container({ size: "content" }),
					section({ variant: "flush" }),
				)}
			>
				<Dashboard />
			</div>
		</SiteMain>
	);
}
