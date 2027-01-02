import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";

const trail = css({
	display: "flex",
	flexWrap: "wrap",
	gap: "0.375rem",
	listStyle: "none",
	margin: 0,
	padding: 0,
	color: "text.muted",
	fontSize: "text-md",
	fontWeight: "normal",
	overflowWrap: "anywhere",
	"& li + li::before": {
		content: '"/" / ""',
		marginInlineEnd: "0.375rem",
	},
	"& a": { color: "inherit", textDecoration: "none" },
	"& a:hover, & a:focus-visible": { textDecoration: "underline" },
});

export function Breadcrumb({
	parent,
	current,
}: {
	parent: ReactNode;
	current: string;
}) {
	const { t } = useTranslation("chrome");
	return (
		<nav aria-label={t("nav.breadcrumb")}>
			<ol className={trail}>
				<li>{parent}</li>
				<li aria-current="page">{current}</li>
			</ol>
		</nav>
	);
}
