import type { PackageRecord, PackageStatus } from "@ty-plus/catalog";
import { Badge, Surface } from "@ty-plus/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

const STATUS_TONES: Record<PackageStatus, "neutral" | "success" | "warning"> = {
	draft: "neutral",
	published: "success",
	revoked: "warning",
};

const metaRow = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "0.5rem 1rem",
	fontSize: "xs",
	color: "text.muted",
});

function formatDate(iso: string | undefined): string | null {
	if (!iso) return null;
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return null;
	return date.toISOString().slice(0, 10);
}

function PackageStatusBadge({ status }: { status: PackageStatus }) {
	const { t } = useTranslation("web");
	return (
		<Badge tone={STATUS_TONES[status]}>{t(`dashboard.status.${status}`)}</Badge>
	);
}

/**
 * Read-only projection of the caller's packages. Mutations live in the
 * per-package action components rendered via `renderActions`.
 */
export function PackageList({
	items,
	renderActions,
}: {
	items: PackageRecord[];
	renderActions?: (pkg: PackageRecord) => ReactNode;
}) {
	const { t } = useTranslation("web");

	if (items.length === 0) {
		return <p className={s.body}>{t("dashboard.packages.empty")}</p>;
	}

	return (
		<ul className={css({ listStyle: "none", margin: 0, padding: 0 })}>
			{items.map((pkg) => {
				const updated = formatDate(pkg.updatedAt);
				const source = pkg.source;
				return (
					<li key={pkg.packageId}>
						<Surface variant="default" padding="md">
							<div className={stack({ gap: 2 })}>
								<div className={cluster({ gap: 2, justify: "between" })}>
									<div className={cluster({ gap: 2 })}>
										<h3 className={s.h3}>{pkg.title}</h3>
										<PackageStatusBadge status={pkg.status} />
									</div>
									<span className={s.muted}>
										{t("dashboard.packages.versionLabel", {
											version: pkg.version,
										})}
									</span>
								</div>
								<p className={metaRow}>
									<span>{pkg.contentId}</span>
									<span>
										{t(`dashboard.form.types.${pkg.type}`, {
											defaultValue: pkg.type,
										})}
									</span>
									{pkg.listing ? (
										<span>{t("dashboard.listingSection.title")}</span>
									) : source?.kind === "github-release" && source.repo ? (
										<span>
											{t("dashboard.packages.sourceGitHub", {
												repo: source.repo,
											})}
										</span>
									) : (
										<span>{t("dashboard.packages.sourceZip")}</span>
									)}
									{updated ? (
										<span>
											{t("dashboard.packages.updatedAt", {
												date: updated,
											})}
										</span>
									) : null}
								</p>
								{renderActions ? renderActions(pkg) : null}
							</div>
						</Surface>
					</li>
				);
			})}
		</ul>
	);
}
