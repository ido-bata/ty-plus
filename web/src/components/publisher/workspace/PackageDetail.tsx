import type { PackageRecord } from "@ty-plus/catalog";
import { Button } from "@ty-plus/ui";
import { ArrowUpRight, File, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { PublisherClient } from "../../../lib/api/publisher";
import { catalogShareUrl } from "../../../lib/catalog/presentation/links";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { Breadcrumb } from "../../Breadcrumb";
import { PackageActions } from "../PackageActions";
import { pageHeading, sectionHeading } from "./page";

const page = css({
	maxWidth: "58rem",
	marginInline: "auto",
	paddingBlock: "1rem 5rem",
	minHeight: "calc(100dvh - 11.5rem)",
});
const identity = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "1rem",
	padding: "1rem",
	backgroundColor: "surface.widget",
});
const icon = css({
	width: "4.5rem",
	height: "4.5rem",
	backgroundColor: "surface.panel",
	display: "grid",
	placeItems: "center",
	flexShrink: 0,
});
const details = css({
	flex: "1 1 12rem",
	minWidth: 0,
	overflowWrap: "anywhere",
});
const table = css({
	width: "100%",
	borderCollapse: "collapse",
	display: { base: "block", md: "table" },
	"& tbody": { display: { base: "block", md: "table-row-group" } },
	"& th, & td": {
		textAlign: "start",
		padding: "0.75rem 0.5rem",
		borderBottomWidth: "hairline",
		borderBottomStyle: "solid",
		borderBottomColor: "border.subtle",
		overflowWrap: "anywhere",
	},
	"& th": { color: "text.muted", fontWeight: "normal", fontSize: "sm" },
	"& thead": { display: { base: "none", md: "table-header-group" } },
	"& tr": { display: { base: "grid", md: "table-row" } },
	"& td": {
		display: { base: "grid", md: "table-cell" },
		gridTemplateColumns: "7rem minmax(0, 1fr)",
		minWidth: 0,
	},
	"& td::before": {
		content: "attr(data-label)",
		display: { base: "block", md: "none" },
		color: "text.muted",
	},
});

export function PackageDetail({
	pkg,
	publisher,
	onChanged,
	admin,
	onBack,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
	admin: boolean;
	onBack: () => void;
}) {
	const { t, i18n } = useTranslation("web");
	const updateId = useId();
	const [updateOpen, setUpdateOpen] = useState(false);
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
	const publicListing = pkg.status === "published" && !pkg.held;
	const canUpdate =
		pkg.status === "published" &&
		!pkg.listing &&
		pkg.source?.kind !== "github-release";
	const date = pkg.publishedAt ? new Date(pkg.publishedAt) : null;
	const published =
		date && !Number.isNaN(date.getTime()) ? dateFormatter.format(date) : "—";
	const source = pkg.listing
		? pkg.listing.canonicalUrl
		: pkg.source?.kind === "github-release"
			? t("dashboard.packages.sourceGitHub", { repo: pkg.source.repo ?? "" })
			: t("dashboard.packages.sourceZip");
	return (
		<div className={`${page} ${stack({ gap: 3, align: "stretch" })}`}>
			<Breadcrumb
				parent={
					<Button
						type="button"
						variant="link"
						uiSize="content"
						onClick={onBack}
					>
						{t("dashboard.packages.title")}
					</Button>
				}
				current={pkg.title}
			/>
			<div className={identity}>
				<span className={icon}>
					<File aria-hidden size={30} />
				</span>
				<div className={details}>
					<h1 className={pageHeading}>{pkg.title}</h1>
					<p className={s.muted}>
						{t(
							pkg.held
								? "dashboard.workspace.held"
								: `dashboard.status.${pkg.status}`,
						)}{" "}
						· {pkg.creatorId} · {t(`dashboard.form.types.${pkg.type}`)}
					</p>
					<p className={s.muted}>
						{publicListing && typeof window !== "undefined"
							? catalogShareUrl(window.location.origin, pkg.contentId)
							: pkg.contentId}
					</p>
				</div>
				{publicListing ? (
					<Button
						as="a"
						variant="default"
						uiSize="lg"
						href={`/catalog/${encodeURIComponent(pkg.contentId)}`}
						end={<ArrowUpRight aria-hidden />}
					>
						{t("dashboard.workspace.openPublic")}
					</Button>
				) : null}
			</div>
			<section className={stack({ gap: 2, align: "stretch" })}>
				<div className={cluster({ gap: 2, justify: "between" })}>
					<h2 className={sectionHeading}>
						{t("dashboard.workspace.versionHistory")}
					</h2>
					{canUpdate ? (
						<Button
							type="button"
							variant="primary"
							uiSize="lg"
							start={<Plus aria-hidden />}
							aria-expanded={updateOpen}
							aria-controls={updateId}
							onClick={() => setUpdateOpen((open) => !open)}
						>
							{t("dashboard.workspace.newVersion")}
						</Button>
					) : null}
				</div>
				<table className={table}>
					<thead>
						<tr>
							{["version", "released", "source", "files", "access"].map(
								(key) => (
									<th scope="col" key={key}>
										{t(`dashboard.workspace.${key}`)}
									</th>
								),
							)}
						</tr>
					</thead>
					<tbody>
						<tr>
							<td data-label={t("dashboard.workspace.version")}>
								{pkg.version ?? t("dashboard.workspace.versionUnknown")}
							</td>
							<td data-label={t("dashboard.workspace.released")}>
								{published}
							</td>
							<td data-label={t("dashboard.workspace.source")}>{source}</td>
							<td data-label={t("dashboard.workspace.files")}>
								{pkg.archive ? (
									<>
										{pkg.archive.sizeBytes.toLocaleString()} B{" "}
										<details>
											<summary>{t("dashboard.workspace.checksum")}</summary>
											{pkg.archive.sha256}
										</details>
									</>
								) : (
									"—"
								)}
							</td>
							<td data-label={t("dashboard.workspace.access")}>
								{t(
									pkg.held
										? "dashboard.workspace.held"
										: `dashboard.status.${pkg.status}`,
								)}
							</td>
						</tr>
					</tbody>
				</table>
			</section>
			<PackageActions
				key={pkg.packageId}
				pkg={pkg}
				publisher={publisher}
				onChanged={onChanged}
				canPublishListings={admin}
				updateOpen={updateOpen}
				updateId={updateId}
			/>
		</div>
	);
}
