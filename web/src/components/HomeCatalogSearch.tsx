import { useNavigate } from "@tanstack/react-router";
import { Button, ListSelect, SearchField } from "@ty-plus/ui";
import { Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	type CatalogFacets,
	formatPlatform,
} from "../lib/catalog/presentation/facets";

const form = css({
	display: "flex",
	gap: "0.75rem",
	alignItems: "center",
	flexWrap: "wrap",
});

const qWrap = css({ flex: "1 1 20rem", minWidth: "12rem" });
const platformWrap = css({ flex: "0 1 14rem", minWidth: "10rem" });

/**
 * Home discovery bar — one keyword field plus an optional software
 * filter, submitting to `/catalog`. Platform options come from the real
 * published set; when facets are unavailable the filter is omitted rather
 * than offering values that cannot match.
 */
export function HomeCatalogSearch({
	facets,
}: {
	facets: CatalogFacets | null;
}) {
	const { t } = useTranslation("web");
	const navigate = useNavigate();
	const [platform, setPlatform] = useState("");

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const q = data.get("q");
		void navigate({
			to: "/catalog",
			search: {
				...(typeof q === "string" && q.trim() ? { q: q.trim() } : {}),
				...(platform ? { platform } : {}),
			},
		});
	};

	const platformOptions = facets?.platforms.length
		? [
				{ value: "", label: t("catalog.filters.platformAll") },
				...facets.platforms.map((p) => ({
					value: p,
					label: formatPlatform(p),
				})),
			]
		: null;

	return (
		<form className={form} onSubmit={onSubmit} role="search">
			<div className={qWrap}>
				<SearchField
					icon={Search}
					uncontrolled
					name="q"
					placeholder={t("catalog.filters.queryPlaceholder")}
					aria-label={t("catalog.filters.queryLabel")}
				/>
			</div>
			{platformOptions ? (
				<div className={platformWrap}>
					<ListSelect
						options={platformOptions}
						value={platform}
						onChange={setPlatform}
						placeholder={t("catalog.filters.platformAll")}
						aria-label={t("catalog.filters.platform")}
					/>
				</div>
			) : null}
			<Button type="submit" variant="primary" uiSize="md">
				{t("catalog.filters.submit")}
			</Button>
		</form>
	);
}
