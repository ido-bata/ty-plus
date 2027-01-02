import type { PackageRecord, PackageStatus } from "@ty-plus/catalog";
import { Badge, Button, IconButton, Input, SearchField } from "@ty-plus/ui";
import { File, Link2, Plus, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { catalogShareUrl } from "../../lib/catalog/presentation/links";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { pageHeading } from "./workspace/page";

type Filter = "all" | "held" | PackageStatus;
const filters: Filter[] = ["all", "published", "draft", "revoked", "held"];
const stateOf = (pkg: PackageRecord): Exclude<Filter, "all"> =>
	pkg.held ? "held" : pkg.status;
const table = css({
	width: "100%",
	borderCollapse: "collapse",
	display: { base: "block", md: "table" },
	"& thead": { display: { base: "none", md: "table-header-group" } },
	"& tbody": { display: { base: "block", md: "table-row-group" } },
	"& tr": {
		display: { base: "grid", md: "table-row" },
		gap: "0.5rem",
		backgroundColor: "surface.dialog",
		borderBottomWidth: "hairline",
		borderBottomStyle: "solid",
		borderBottomColor: "border.subtle",
		padding: { base: "1rem", md: 0 },
	},
	"& th": {
		backgroundColor: "surface.widget",
		textAlign: "start",
		color: "text.muted",
		fontSize: "sm",
		fontWeight: "normal",
		padding: "0.5rem",
	},
	"& td": {
		display: { base: "grid", md: "table-cell" },
		gridTemplateColumns: "minmax(6rem, auto) minmax(0, 1fr)",
		gap: "0.5rem",
		verticalAlign: "middle",
		padding: { base: 0, md: "0.5rem" },
		overflowWrap: "anywhere",
	},
	"& td::before": {
		content: "attr(data-label)",
		color: "text.muted",
		display: { base: "block", md: "none" },
	},
});
const shell = css({ maxWidth: "60rem", marginInline: "auto", minWidth: 0 });
const controls = css({
	display: "flex",
	flexWrap: "wrap",
	gap: "0.75rem",
	justifyContent: "space-between",
	alignItems: "center",
});
const newSubmission = css({ width: "12rem", maxWidth: "100%" });
const search = css({
	display: "flex",
	flex: "1 1 14rem",
	maxWidth: "23rem",
	gap: "0.5rem",
	alignItems: "end",
	minWidth: 0,
});
const icon = css({
	width: "4rem",
	height: "4rem",
	backgroundColor: "surface.panel",
	display: "grid",
	placeItems: "center",
	flexShrink: 0,
});
const packageName = css({
	display: "block",
	fontSize: "text-display-sm",
	fontWeight: "semibold",
	whiteSpace: "normal",
	textAlign: "start",
	overflowWrap: "anywhere",
});
const packageType = css({ fontSize: "text-prompt", color: "text.muted" });
const packageButton = css({
	display: "flex",
	alignItems: "center",
	gap: "1rem",
	minWidth: 0,
	textAlign: "start",
});

export function PackageList({
	items,
	onSelect,
	onNew,
	onRefresh,
	pending,
}: {
	items: PackageRecord[];
	onSelect: (packageId: string) => void;
	onNew: () => void;
	onRefresh: () => void;
	pending: boolean;
}) {
	const { t, i18n } = useTranslation("web");
	const [filter, setFilter] = useState<Filter>("all");
	const [query, setQuery] = useState("");
	const [copy, setCopy] = useState<{
		id: string;
		manual: boolean;
		url: string;
	} | null>(null);
	const dateFormatter = useMemo(
		() =>
			new Intl.DateTimeFormat(i18n.resolvedLanguage, {
				day: "numeric",
				month: "short",
				year: "numeric",
				timeZone: "UTC",
			}),
		[i18n.resolvedLanguage],
	);
	const visible = items.filter(
		(pkg) =>
			(filter === "all" || stateOf(pkg) === filter) &&
			`${pkg.title} ${pkg.contentId} ${pkg.packageId}`
				.toLowerCase()
				.includes(query.toLowerCase()),
	);
	const copyUrl = async (pkg: PackageRecord) => {
		const url = catalogShareUrl(window.location.origin, pkg.contentId);
		try {
			await navigator.clipboard.writeText(url);
			setCopy({ id: pkg.packageId, manual: false, url });
		} catch {
			setCopy({ id: pkg.packageId, manual: true, url });
		}
	};
	const formatDate = (value: string) => {
		const date = new Date(value);
		return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
	};

	return (
		<div className={`${shell} ${stack({ gap: 3, align: "stretch" })}`}>
			<div className={cluster({ gap: 2, justify: "between" })}>
				<div>
					<h1 className={pageHeading}>{t("dashboard.packages.title")}</h1>
					<p className={s.muted}>{t("dashboard.workspace.packagesLead")}</p>
				</div>
				<div className={newSubmission}>
					<Button
						type="button"
						variant="primary"
						uiSize="lg"
						fullWidth
						onClick={onNew}
						start={<Plus aria-hidden />}
					>
						{t("dashboard.workspace.newSubmission")}
					</Button>
				</div>
			</div>
			<div className={controls}>
				<div className={cluster({ gap: 1 })}>
					{filters.map((item) => (
						<Button
							key={item}
							type="button"
							variant={filter === item ? "secondary" : "default"}
							uiSize="lg"
							aria-pressed={filter === item}
							onClick={() => setFilter(item)}
						>
							{t(
								item === "all" || item === "held"
									? `dashboard.workspace.${item}`
									: `dashboard.status.${item}`,
							)}{" "}
							{item === "all"
								? items.length
								: items.filter((pkg) => stateOf(pkg) === item).length}
						</Button>
					))}
				</div>
				<div className={search}>
					<SearchField
						icon={Search}
						uiSize="lg"
						aria-label={t("dashboard.workspace.searchPackages")}
						placeholder={t("dashboard.workspace.searchPackages")}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<IconButton
						variant="default"
						size="lg"
						aria-label={
							pending
								? t("dashboard.packages.refreshing")
								: t("dashboard.packages.refresh")
						}
						disabled={pending}
						onClick={onRefresh}
					>
						<RefreshCw size={16} aria-hidden />
					</IconButton>
				</div>
			</div>
			<table className={table}>
				<thead>
					<tr>
						{["package", "status", "version", "updated", "actions"].map(
							(key) => (
								<th scope="col" key={key}>
									{t(`dashboard.workspace.${key}`)}
								</th>
							),
						)}
					</tr>
				</thead>
				<tbody>
					{visible.map((pkg) => {
						const state = stateOf(pkg);
						const canShare = state === "published";
						return (
							<tr key={pkg.packageId}>
								<td data-label={t("dashboard.workspace.package")}>
									<Button
										type="button"
										variant="bare"
										uiSize="content"
										onClick={() => onSelect(pkg.packageId)}
									>
										<span className={packageButton}>
											<span className={icon} aria-hidden>
												<File aria-hidden size={28} />
											</span>
											<span className={css({ minWidth: 0 })}>
												<span className={packageName}>{pkg.title}</span>
												<span className={packageType} aria-hidden>
													{t(`dashboard.form.types.${pkg.type}`, {
														defaultValue: pkg.type,
													})}
												</span>
											</span>
										</span>
									</Button>
								</td>
								<td data-label={t("dashboard.workspace.status")}>
									<Badge uiSize="md">
										{t(
											state === "held"
												? "dashboard.workspace.held"
												: `dashboard.status.${state}`,
										)}
									</Badge>
								</td>
								<td data-label={t("dashboard.workspace.version")}>
									{pkg.status === "published"
										? pkg.version
											? `v${pkg.version}`
											: t("dashboard.workspace.versionUnknown")
										: "—"}
								</td>
								<td data-label={t("dashboard.workspace.updated")}>
									{formatDate(pkg.updatedAt)}
								</td>
								<td data-label={t("dashboard.workspace.actions")}>
									{canShare ? (
										<IconButton
											variant="default"
											aria-label={t("dashboard.workspace.copyPublicUrl", {
												title: pkg.title,
											})}
											onClick={() => void copyUrl(pkg)}
										>
											<Link2 aria-hidden size={16} />
										</IconButton>
									) : (
										"—"
									)}
									{canShare && copy?.id === pkg.packageId ? (
										copy.manual ? (
											<div role="status">
												<span>{t("catalog.share.manualHint")}</span>
												<Input
													readOnly
													value={copy.url}
													aria-label={t("catalog.share.urlLabel")}
													onFocus={(event) => event.currentTarget.select()}
												/>
											</div>
										) : (
											<span role="status">{t("catalog.share.copied")}</span>
										)
									) : null}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
			{visible.length === 0 ? (
				<p className={s.body}>
					{t(
						items.length === 0
							? "dashboard.packages.empty"
							: "dashboard.workspace.noMatch",
					)}
				</p>
			) : null}
		</div>
	);
}
