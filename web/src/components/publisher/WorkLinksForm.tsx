import {
	MAX_ANNOUNCEMENTS,
	MAX_AUTHOR_PROFILES,
	MAX_WORK_LINKS,
	type PackageRecord,
	type WorkLinkInput,
	type WorkLinkKind,
	type WorkLinkProvider,
	type WorkLinkRecord,
} from "@ty-plus/catalog";
import { Button, Input, ListSelect, Notice } from "@ty-plus/ui";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import type { PublisherClient } from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

const WORK_LINK_PROVIDERS: readonly WorkLinkProvider[] = [
	"x",
	"bluesky",
	"github",
];
const WORK_LINK_KINDS: readonly WorkLinkKind[] = [
	"author-profile",
	"announcement",
];

const PROVIDER_LABELS: Record<WorkLinkProvider, string> = {
	x: "X",
	bluesky: "Bluesky",
	github: "GitHub",
};

/** Editable row — `version` stays a raw string; SemVer is server-checked. */
interface DraftLink {
	/** Stable React key — the server `linkId` for saved rows, a local id for drafts. */
	id: string;
	kind: WorkLinkKind;
	provider: WorkLinkProvider;
	url: string;
	version: string;
}

const rowGrid = css({
	display: "grid",
	gridTemplateColumns: {
		base: "1fr",
		md: "minmax(9rem, 1fr) minmax(9rem, 1fr) minmax(0, 3fr)",
	},
	gap: "0.5rem",
	alignItems: "end",
});

const fieldGroupClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	minWidth: 0,
});

const fieldLabel = css({
	fontSize: "xs",
	fontWeight: "medium",
	color: "text.muted",
});

const versionRow = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", md: "minmax(9rem, 1fr) minmax(0, 3fr)" },
	gap: "0.5rem",
	alignItems: "end",
});

function toDraft(record: WorkLinkRecord): DraftLink {
	return {
		id: record.linkId,
		kind: record.kind,
		provider: record.provider,
		url: record.url,
		version: record.version ?? "",
	};
}

// GitHub has no announcement-post shape — the server rejects those,
// so the picker only offers providers the kind supports.
function providerOptions(kind: WorkLinkKind) {
	return WORK_LINK_PROVIDERS.filter(
		(provider) => kind === "author-profile" || provider !== "github",
	).map((provider) => ({
		value: provider,
		label: PROVIDER_LABELS[provider],
	}));
}

function toInput(draft: DraftLink): WorkLinkInput {
	const version = draft.version.trim();
	return {
		kind: draft.kind,
		provider: draft.provider,
		url: draft.url.trim(),
		...(draft.kind === "announcement" && version.length > 0 ? { version } : {}),
	};
}

/**
 * Author SNS link editor for one package (Issue #1190). The link set is
 * a full replacement on save (`PUT …/links`): the author adds, edits
 * and removes profile + announcement URLs here, and an empty set clears
 * every link. The server owns all validation — provider/kind allowlist,
 * URL shapes, the profile↔announcement account rule, and caps — so this
 * form only guards obviously-empty rows client-side. Third-party
 * listings never reach this component (the server rejects their links).
 */
export function WorkLinksForm({
	pkg,
	publisher,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
}) {
	const { t } = useTranslation("web");
	const formId = useId();
	const [open, setOpen] = useState(false);
	const loadedRef = useRef(false);
	const [loading, setLoading] = useState(false);
	const [drafts, setDrafts] = useState<DraftLink[]>([]);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	const patchDraft = (index: number, next: Partial<DraftLink>) => {
		setDrafts((prev) =>
			prev.map((row, i) => (i === index ? { ...row, ...next } : row)),
		);
	};

	const load = async () => {
		if (loadedRef.current || loading) return;
		setLoading(true);
		setError(null);
		try {
			const response = await publisher.getWorkLinks(pkg.packageId);
			setDrafts(response.items.map(toDraft));
			loadedRef.current = true;
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setLoading(false);
		}
	};

	const handleToggle = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
		const isOpen = event.currentTarget.open;
		setOpen(isOpen);
		if (isOpen) void load();
	};

	const profileCount = drafts.filter((d) => d.kind === "author-profile").length;
	const announcementCount = drafts.filter(
		(d) => d.kind === "announcement",
	).length;
	const canAddProfile =
		profileCount < MAX_AUTHOR_PROFILES && drafts.length < MAX_WORK_LINKS;
	const canAddAnnouncement =
		announcementCount < MAX_ANNOUNCEMENTS && drafts.length < MAX_WORK_LINKS;

	const addDraft = (kind: WorkLinkKind) => {
		setDrafts((prev) => [
			...prev,
			{
				id: crypto.randomUUID(),
				kind,
				provider: "x",
				url: "",
				version: "",
			},
		]);
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const emptyIndex = drafts.findIndex((d) => d.url.trim().length === 0);
		if (emptyIndex !== -1) {
			setError(t("dashboard.links.errors.emptyUrl"));
			return;
		}
		setPending(true);
		setError(null);
		setNotice(null);
		try {
			const response = await publisher.putWorkLinks(pkg.packageId, {
				links: drafts.map(toInput),
			});
			setDrafts(response.items.map(toDraft));
			loadedRef.current = true;
			setNotice(t("dashboard.links.saved"));
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<details className={stack({ gap: 2 })} onToggle={handleToggle}>
			<summary className={s.body}>{t("dashboard.links.toggle")}</summary>
			{open ? (
				<form
					id={`${formId}-form`}
					className={stack({ gap: 2 })}
					onSubmit={handleSubmit}
					aria-label={t("dashboard.links.formLabel")}
				>
					<p className={s.body}>{t("dashboard.links.hint")}</p>
					{loading ? (
						<p className={s.muted} role="status">
							{t("dashboard.links.loading")}
						</p>
					) : null}
					{drafts.length === 0 && !loading ? (
						<p className={s.muted}>{t("dashboard.links.empty")}</p>
					) : null}
					{drafts.map((draft, index) => (
						<div className={stack({ gap: 1 })} key={draft.id}>
							<div className={rowGrid}>
								<div className={fieldGroupClass}>
									<span className={fieldLabel}>
										{t("dashboard.links.kindLabel")}
									</span>
									<ListSelect
										aria-label={t("dashboard.links.kindLabel")}
										value={draft.kind}
										onChange={(value) => {
											const kind = value as WorkLinkKind;
											patchDraft(index, {
												kind,
												// GitHub has no announcement shape —
												// move the row to a supported provider.
												...(kind === "announcement" &&
												draft.provider === "github"
													? { provider: "x" as const }
													: {}),
											});
										}}
										options={WORK_LINK_KINDS.map((kind) => ({
											value: kind,
											label: t(`dashboard.links.kinds.${kind}`),
										}))}
									/>
								</div>
								<div className={fieldGroupClass}>
									<span className={fieldLabel}>
										{t("dashboard.links.providerLabel")}
									</span>
									<ListSelect
										aria-label={t("dashboard.links.providerLabel")}
										value={draft.provider}
										onChange={(value) =>
											patchDraft(index, {
												provider: value as WorkLinkProvider,
											})
										}
										options={providerOptions(draft.kind)}
									/>
								</div>
								<div className={fieldGroupClass}>
									<Input
										label={t("dashboard.links.urlLabel")}
										name={`link-url-${index}`}
										value={draft.url}
										onChange={(event) =>
											patchDraft(index, { url: event.target.value })
										}
										autoComplete="off"
										spellCheck={false}
									/>
								</div>
							</div>
							{draft.kind === "announcement" ? (
								<div className={versionRow}>
									<div className={fieldGroupClass}>
										<Input
											label={t("dashboard.links.versionLabel")}
											name={`link-version-${index}`}
											value={draft.version}
											onChange={(event) =>
												patchDraft(index, {
													version: event.target.value,
												})
											}
											autoComplete="off"
											spellCheck={false}
										/>
									</div>
									<span className={s.muted}>
										{t("dashboard.links.versionHint")}
									</span>
								</div>
							) : null}
							<div>
								<Button
									type="button"
									variant="ghost"
									uiSize="sm"
									onClick={() =>
										setDrafts((prev) => prev.filter((_, i) => i !== index))
									}
								>
									{t("dashboard.links.remove")}
								</Button>
							</div>
						</div>
					))}
					<div className={cluster({ gap: 2 })}>
						<Button
							type="button"
							variant="outline"
							uiSize="sm"
							onClick={() => addDraft("author-profile")}
							disabled={!canAddProfile}
						>
							{t("dashboard.links.addProfile")}
						</Button>
						<Button
							type="button"
							variant="outline"
							uiSize="sm"
							onClick={() => addDraft("announcement")}
							disabled={!canAddAnnouncement}
						>
							{t("dashboard.links.addAnnouncement")}
						</Button>
					</div>
					<div className={cluster({ gap: 2 })}>
						<Button type="submit" variant="default" disabled={pending}>
							{pending
								? t("dashboard.links.saving")
								: t("dashboard.links.save")}
						</Button>
					</div>
					{error ? (
						<Notice tone="error" role="alert">
							{error}
						</Notice>
					) : null}
					{notice ? (
						<Notice tone="success" role="status">
							{notice}
						</Notice>
					) : null}
				</form>
			) : null}
		</details>
	);
}
