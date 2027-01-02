import type { CreatorPrincipal, PackageRecord } from "@ty-plus/catalog";
import { Button, Notice } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { AuthClient } from "../../../lib/api/auth";
import type { PublisherClient } from "../../../lib/api/publisher";
import { stack, webFrame } from "../../../styles/layout";
import type { DashboardHeader } from "../Dashboard";
import { ListingForm } from "../listing/Form";
import type { Destination } from "../navigation";
import { PackageList } from "../PackageList";
import { PublishForm } from "../PublishForm";
import { PackageDetail } from "./PackageDetail";
import { pageHeading } from "./page";
import { RelationshipPicker } from "./RelationshipPicker";

const content = css({
	paddingBlock: { base: "2rem", md: "5rem" },
	minHeight: "calc(100dvh - 11.5rem)",
});
type FormView = "upload" | "introduce" | "author";

export function WorkspaceViews({
	principal,
	auth,
	publisher,
	items,
	current,
	onNavigate,
	onSignedOut,
	onChanged,
	onRefresh,
	listError,
	listPending,
	renderHeader,
}: {
	principal: CreatorPrincipal;
	auth: AuthClient;
	publisher: PublisherClient;
	items: PackageRecord[];
	current?: Destination;
	onNavigate?: (next: Destination) => void;
	onSignedOut: () => void;
	onChanged: (record: PackageRecord) => void;
	onRefresh: () => void;
	listError: string | null;
	listPending: boolean;
	renderHeader?: DashboardHeader;
}) {
	const { t } = useTranslation("web");
	const [local, setLocal] = useState<Destination>({ view: "packages" });
	const [visited, setVisited] = useState<{
		forms: Set<FormView>;
		packages: Set<string>;
		completed: FormView | null;
	}>({ forms: new Set(), packages: new Set(), completed: null });
	const [generation, setGeneration] = useState({
		upload: 0,
		introduce: 0,
		author: 0,
	});
	const view = current ?? local;
	const go = onNavigate ?? setLocal;
	const admin = principal.role === "admin";
	const selected =
		view.view === "manage"
			? items.find((item) => item.packageId === view.packageId)
			: undefined;

	const formView: FormView | null =
		view.view === "upload" ||
		(admin && (view.view === "introduce" || view.view === "author"))
			? view.view
			: null;
	const addForm =
		formView !== null &&
		formView !== visited.completed &&
		!visited.forms.has(formView);
	const addPackage =
		selected !== undefined && !visited.packages.has(selected.packageId);
	const clearCompleted =
		visited.completed !== null && visited.completed !== view.view;
	if (addForm || addPackage || clearCompleted) {
		const forms = new Set(visited.forms);
		const packages = new Set(visited.packages);
		if (addForm && formView) forms.add(formView);
		if (addPackage && selected) packages.add(selected.packageId);
		setVisited({
			forms,
			packages,
			completed: clearCompleted ? null : visited.completed,
		});
	}

	const finished = (
		kind: "upload" | "introduce" | "author",
		record: PackageRecord,
		complete = true,
	) => {
		onChanged(record);
		onRefresh();
		if (!complete) return;
		setVisited((previous) => {
			const forms = new Set(previous.forms);
			forms.delete(kind);
			return { ...previous, forms, completed: kind };
		});
		setGeneration((previous) => ({ ...previous, [kind]: previous[kind] + 1 }));
		go({ view: "manage", packageId: record.packageId });
	};

	return (
		<>
			{renderHeader?.({ principal, auth, onSignedOut, view: view.view, go })}
			<div id="main" tabIndex={-1} className={webFrame}>
				<div hidden={view.view !== "packages"}>
					<div className={content}>
						{listError ? (
							<Notice tone="error" role="alert">
								{listError}
							</Notice>
						) : null}
						<PackageList
							items={items}
							onSelect={(packageId) => go({ view: "manage", packageId })}
							onNew={() => go({ view: "new" })}
							onRefresh={onRefresh}
							pending={listPending}
						/>
					</div>
				</div>
				{items.map((item) =>
					visited.packages.has(item.packageId) ||
					item.packageId === selected?.packageId ? (
						<div
							key={item.packageId}
							hidden={
								view.view !== "manage" || view.packageId !== item.packageId
							}
						>
							<PackageDetail
								pkg={item}
								publisher={publisher}
								onChanged={onChanged}
								admin={admin}
								onBack={() => go({ view: "packages" })}
							/>
						</div>
					) : null,
				)}
				{view.view === "manage" && !selected ? (
					<div className={content}>
						<h1 className={pageHeading}>{t("dashboard.packages.title")}</h1>
						{listPending ? (
							<p role="status">{t("dashboard.loading")}</p>
						) : (
							<Notice tone="error" role="alert">
								{t("dashboard.errors.notFound")}
							</Notice>
						)}
						<Button
							type="button"
							variant="secondary"
							onClick={() => go({ view: "packages" })}
						>
							{t("dashboard.packages.title")}
						</Button>
					</div>
				) : null}
				<div hidden={view.view !== "new"}>
					<RelationshipPicker admin={admin} go={go} />
				</div>
				{visited.forms.has("upload") || view.view === "upload" ? (
					<div hidden={view.view !== "upload"}>
						<div
							className={`${content} ${stack({ gap: 3, align: "stretch" })}`}
						>
							<h1 className={pageHeading}>
								{t("dashboard.workspace.newSubmission")}
							</h1>
							<Button
								type="button"
								variant="secondary"
								onClick={() => go({ view: "new" })}
							>
								{t("dashboard.workspace.back")}
							</Button>
							{admin ? (
								<Button
									type="button"
									variant="secondary"
									onClick={() => go({ view: "author" })}
								>
									{t("dashboard.workspace.authorListing")}
								</Button>
							) : null}
							<PublishForm
								key={generation.upload}
								publisher={publisher}
								onPublished={(record, complete) =>
									finished("upload", record, complete)
								}
							/>
						</div>
					</div>
				) : null}
				{admin &&
				(visited.forms.has("introduce") || view.view === "introduce") ? (
					<div hidden={view.view !== "introduce"}>
						<ListingForm
							key={generation.introduce}
							publisher={publisher}
							onChanged={(record) => finished("introduce", record)}
							relation="third-party"
							onBack={() => go({ view: "new" })}
						/>
					</div>
				) : null}
				{admin && (visited.forms.has("author") || view.view === "author") ? (
					<div hidden={view.view !== "author"}>
						<ListingForm
							key={generation.author}
							publisher={publisher}
							onChanged={(record) => finished("author", record)}
							relation="author"
							onBack={() => go({ view: "upload" })}
						/>
					</div>
				) : null}
				{!admin && (view.view === "introduce" || view.view === "author") ? (
					<div className={content}>
						<h1 className={pageHeading}>
							{t("dashboard.workspace.newSubmission")}
						</h1>
						<Notice tone="error" role="alert">
							{t("dashboard.errors.forbidden")}
						</Notice>
						<Button
							type="button"
							variant="secondary"
							onClick={() => go({ view: "new" })}
						>
							{t("dashboard.workspace.back")}
						</Button>
					</div>
				) : null}
			</div>
		</>
	);
}
