import { PACKAGE_SEMVER_PATTERN, type PackageRecord } from "@ty-plus/catalog";
import { Button, Checkbox, Input, Notice } from "@ty-plus/ui";
import { useEffect, useId, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import {
	formatByteSize,
	MAX_PACKAGE_ZIP_BYTES,
	validatePackageZip,
} from "../../lib/api/package/archive";
import {
	PackageZipError,
	updateManifestVersionInZip,
} from "../../lib/api/package/zip";
import type {
	PackageActionResult,
	PublisherClient,
} from "../../lib/api/publisher";
import { suggestNextVersion } from "../../lib/version";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { ListingForm } from "./listing/Form";
import { WorkLinksForm } from "./WorkLinksForm";
import { sectionHeading } from "./workspace/page";

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
	gap: "0.75rem",
});

const confirmPanel = css({
	padding: "0.75rem",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	backgroundColor: "surface.widget",
});
const revokeAction = css({ width: "13.75rem", maxWidth: "100%" });

const fieldErrorStyle = css({
	fontSize: "xs",
	color: "status.error",
});

function ActionError({ message }: { message: string | null }) {
	if (!message) return null;
	return (
		<Notice tone="error" role="alert">
			{message}
		</Notice>
	);
}

function ActionNotice({ message }: { message: string | null }) {
	if (!message) return null;
	return (
		<Notice tone="success" role="status">
			{message}
		</Notice>
	);
}

function ActionWarning({ message }: { message: string | null }) {
	if (!message) return null;
	return (
		<Notice tone="warning" role="status">
			{message}
		</Notice>
	);
}

/**
 * `archiveCleanup: "incomplete"` means the state change committed but some
 * stored archive objects survived deletion. It must surface as a warning —
 * never silently as a clean success (Issue #1030 contract).
 */
function cleanupWarning(result: PackageActionResult): boolean {
	return result.archiveCleanup === "incomplete";
}

function PublishButton({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const handlePublish = async () => {
		setPending(true);
		setError(null);
		try {
			onChanged(await publisher.publishPackage(pkg.packageId));
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<div className={stack({ gap: 2 })}>
			<div>
				<Button
					type="button"
					variant="primary"
					onClick={handlePublish}
					disabled={pending}
				>
					{pending
						? t("dashboard.actions.publishing")
						: t("dashboard.actions.publish")}
				</Button>
			</div>
			<ActionError message={error} />
		</div>
	);
}

/**
 * Syncs and publishes a GitHub Release source (ADR-0009 contract 4,
 * Issue #1029). `POST …/source/github` registers `{repo, tag?}` and
 * immediately performs the same ingest as the release webhook — fetch
 * the release, verify the ZIP asset and manifest, stage, publish — so
 * the control is a publish action and carries the same rights/policy
 * attestation as the publish form. Future releases on the repository
 * keep syncing via `/webhooks/github`.
 */
function GitHubSourceForm({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const formId = useId();
	const [repo, setRepo] = useState(pkg.source?.repo ?? "");
	const [tag, setTag] = useState(pkg.source?.tag ?? "");
	const [agree, setAgree] = useState(false);
	const [agreeError, setAgreeError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	const repoInvalid = repo.length > 0 && !GITHUB_REPO_PATTERN.test(repo);

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (repoInvalid || repo.trim().length === 0 || !agree) {
			setAgreeError(agree ? null : t("dashboard.form.errors.agree"));
			return;
		}
		setPending(true);
		setError(null);
		setNotice(null);
		setAgreeError(null);
		try {
			const trimmedTag = tag.trim();
			const record = await publisher.registerGitHubSource(pkg.packageId, {
				repo: repo.trim(),
				...(trimmedTag.length > 0 ? { tag: trimmedTag } : {}),
			});
			onChanged(record);
			// `archiveCleanup: "incomplete"` is surfaced by the parent-level
			// warning; the sync itself still succeeded, so keep the saved
			// notice unless cleanup failed — then the warning replaces it.
			setNotice(cleanupWarning(record) ? null : t("dashboard.github.saved"));
			setAgree(false);
		} catch (cause) {
			setError(describeApiError(t, cause));
			// The sync can fail after partially applying server-side (source
			// saved, archive staged, status demoted). Refetch so the row
			// shows the real state instead of the stale pre-submit record.
			const fresh = await publisher.getPackage(pkg.packageId).catch(() => null);
			if (fresh) onChanged(fresh);
		} finally {
			setPending(false);
		}
	};

	return (
		<details className={stack({ gap: 2 })}>
			<summary className={s.body}>{t("dashboard.github.toggle")}</summary>
			<form
				id={`${formId}-form`}
				className={stack({ gap: 2 })}
				onSubmit={handleSubmit}
				aria-label={t("dashboard.github.formLabel")}
			>
				<p className={s.body}>{t("dashboard.github.hint")}</p>
				<div className={fieldGrid}>
					<Input
						label={t("dashboard.github.repoLabel")}
						name="repo"
						value={repo}
						onChange={(event) => setRepo(event.target.value)}
						required
						pattern={GITHUB_REPO_PATTERN.source}
						error={repoInvalid ? t("dashboard.github.repoInvalid") : undefined}
						autoComplete="off"
						spellCheck={false}
					/>
					<div className={stack({ gap: 1 })}>
						<Input
							label={t("dashboard.github.tagLabel")}
							name="tag"
							value={tag}
							onChange={(event) => setTag(event.target.value)}
							autoComplete="off"
							spellCheck={false}
						/>
						<span className={s.muted}>
							{t("dashboard.github.tagLatestHint")}
						</span>
					</div>
				</div>
				<div className={stack({ gap: 1 })}>
					<Checkbox
						label={t("dashboard.form.agreeLabel")}
						checked={agree}
						onChange={(event) => {
							setAgree(event.target.checked);
							if (event.target.checked) setAgreeError(null);
						}}
					/>
					<p className={s.muted}>
						<Trans
							i18nKey="dashboard.form.agreeHint"
							ns="web"
							components={{
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								1: <a className={s.link} href="/submission" />,
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								2: <a className={s.link} href="/terms" />,
							}}
						/>
					</p>
					{agreeError ? (
						<span className={fieldErrorStyle}>{agreeError}</span>
					) : null}
				</div>
				<div className={cluster({ gap: 2 })}>
					<Button type="submit" variant="default" disabled={pending}>
						{pending
							? t("dashboard.github.saving")
							: t("dashboard.github.save")}
					</Button>
				</div>
				<ActionError message={error} />
				<ActionNotice message={notice} />
			</form>
		</details>
	);
}

/**
 * Two-step revoke: the destructive call only fires after the owner ticks
 * the rights/terms attestation inside the revealed confirm panel
 * (ADR-0009: revoke is terminal, `revoked` packageIds are not reusable).
 */
function RevokeButton({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const revokeActionRef = useRef<HTMLDivElement>(null);
	const revokePanelRef = useRef<HTMLDivElement>(null);
	const restoreRevokeFocus = useRef(false);
	const [open, setOpen] = useState(false);
	const [attested, setAttested] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (open) {
			revokePanelRef.current?.querySelector("input")?.focus();
		} else if (restoreRevokeFocus.current) {
			restoreRevokeFocus.current = false;
			revokeActionRef.current?.querySelector("button")?.focus();
		}
	}, [open]);

	const handleConfirm = async () => {
		if (!attested) return;
		setPending(true);
		setError(null);
		try {
			onChanged(await publisher.revokePackage(pkg.packageId));
			setOpen(false);
			setAttested(false);
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<div className={stack({ gap: 2 })}>
			{!open ? (
				<div className={revokeAction} ref={revokeActionRef}>
					<Button
						type="button"
						variant="default"
						uiSize="touch"
						fullWidth
						onClick={() => setOpen(true)}
					>
						{t("dashboard.revoke.open")}
					</Button>
				</div>
			) : null}
			{open ? (
				<div className={confirmPanel} ref={revokePanelRef}>
					<div className={stack({ gap: 2 })}>
						<Notice tone="warning">{t("dashboard.revoke.warning")}</Notice>
						<Checkbox
							label={t("dashboard.revoke.attestation")}
							checked={attested}
							onChange={(event) => setAttested(event.target.checked)}
						/>
						<div className={cluster({ gap: 2 })}>
							<Button
								type="button"
								variant="danger"
								onClick={handleConfirm}
								disabled={pending || !attested}
							>
								{pending
									? t("dashboard.revoke.confirming")
									: t("dashboard.revoke.confirm")}
							</Button>
							<Button
								type="button"
								variant="ghost"
								onClick={() => {
									restoreRevokeFocus.current = true;
									setOpen(false);
									setAttested(false);
								}}
								disabled={pending}
							>
								{t("dashboard.revoke.cancel")}
							</Button>
						</div>
					</div>
				</div>
			) : null}
			<ActionError message={error} />
		</div>
	);
}

/**
 * Replacement-archive flow for a published ZIP package (Issue #1037).
 * `PUT …/archive` stages the new bytes as a candidate — the live revision
 * keeps serving until `POST …/publish` commits the swap, so a failed
 * publish leaves the previous version untouched and the same packageId
 * retries without creating a duplicate. The manifest inside the ZIP must
 * carry a SemVer higher than the published one; the server enforces it.
 * Reuses the publish form's rights/policy attestation.
 */
function UpdateArchiveForm({
	pkg,
	publisher,
	onChanged,
	open,
	id,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
	open: boolean;
	id: string;
}) {
	const { t } = useTranslation("web");
	const formId = useId();
	const archiveRef = useRef<File | null>(null);
	const [version, setVersion] = useState(() =>
		suggestNextVersion(pkg.version ?? ""),
	);
	// One state object keeps submit-time updates on a single setter.
	const [state, setState] = useState({
		agree: false,
		agreeError: null as string | null,
		archiveError: null as string | null,
		versionError: null as string | null,
		pending: false,
		error: null as string | null,
		notice: null as string | null,
	});
	const patch = (next: Partial<typeof state>) =>
		setState((prev) => ({ ...prev, ...next }));

	const archiveIssue = (file: File | null) => {
		const issue = validatePackageZip(file);
		if (issue === "missing") return t("dashboard.form.errors.archiveRequired");
		if (issue === "wrong_type") return t("dashboard.form.errors.archiveType");
		if (issue === "empty") return t("dashboard.form.errors.archiveEmpty");
		if (issue === "too_large")
			return t("dashboard.form.errors.archiveTooLarge", {
				max: formatByteSize(MAX_PACKAGE_ZIP_BYTES),
			});
		return null;
	};

	const describeUpdateError = (cause: unknown): string => {
		if (cause instanceof PackageZipError) {
			if (cause.reason === "manifest_invalid")
				return t("dashboard.form.errors.manifestInvalid");
			if (cause.reason === "too_large")
				return t("dashboard.form.errors.archiveTooLarge", {
					max: formatByteSize(MAX_PACKAGE_ZIP_BYTES),
				});
			return t("dashboard.form.errors.archiveInvalid");
		}
		return describeApiError(t, cause);
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const archiveMessage = archiveIssue(archiveRef.current);
		const trimmedVersion = version.trim();
		const versionMessage =
			trimmedVersion.length === 0 ||
			!PACKAGE_SEMVER_PATTERN.test(trimmedVersion)
				? t("dashboard.form.errors.version")
				: null;
		if (archiveMessage || versionMessage || !state.agree) {
			patch({
				archiveError: archiveMessage,
				versionError: versionMessage,
				agreeError: state.agree ? null : t("dashboard.form.errors.agree"),
			});
			return;
		}
		const archiveFile = archiveRef.current;
		if (!archiveFile) return;
		patch({ pending: true, error: null, notice: null, agreeError: null });
		try {
			const original = new Uint8Array(await archiveFile.arrayBuffer());
			const repacked = await updateManifestVersionInZip(
				original,
				trimmedVersion,
				() => publisher.getArchiveManifest(pkg.packageId),
			);
			if (repacked.byteLength > MAX_PACKAGE_ZIP_BYTES) {
				throw new PackageZipError(
					"Archive exceeds the size limit.",
					"too_large",
				);
			}
			const archive = new Blob([repacked], { type: "application/zip" });
			await publisher.uploadArchive(pkg.packageId, archive);
			const record = await publisher.publishPackage(pkg.packageId);
			onChanged(record);
			// Incomplete archive cleanup is reported by the parent-level
			// warning; the publish itself succeeded either way.
			patch({
				notice: cleanupWarning(record) ? null : t("dashboard.update.published"),
				agree: false,
			});
			archiveRef.current = null;
		} catch (cause) {
			patch({ error: describeUpdateError(cause) });
			// The upload may have staged a candidate before the publish
			// failed; refetch so the row reflects the real server state.
			const fresh = await publisher.getPackage(pkg.packageId).catch(() => null);
			if (fresh) onChanged(fresh);
		} finally {
			patch({ pending: false });
		}
	};

	return (
		<div id={id} hidden={!open}>
			<form
				id={`${formId}-form`}
				className={stack({ gap: 2 })}
				onSubmit={handleSubmit}
				aria-label={t("dashboard.update.formLabel")}
			>
				<p className={s.body}>{t("dashboard.update.hint")}</p>
				<div className={stack({ gap: 1 })}>
					<Input
						label={t("dashboard.form.versionLabel")}
						name="version"
						value={version}
						onChange={(event) => {
							setVersion(event.target.value);
							if (state.versionError) patch({ versionError: null });
						}}
						required
						error={state.versionError ?? undefined}
						autoComplete="off"
						spellCheck={false}
					/>
				</div>
				<div className={stack({ gap: 1 })}>
					<Input
						label={t("dashboard.update.archiveLabel")}
						id={`${formId}-archive`}
						type="file"
						name="archive"
						accept=".zip,application/zip"
						error={state.archiveError ?? undefined}
						onChange={(event) => {
							archiveRef.current = event.target.files?.[0] ?? null;
							if (state.archiveError) patch({ archiveError: null });
						}}
					/>
					<span className={s.muted}>
						{t("dashboard.form.archiveHint", {
							max: formatByteSize(MAX_PACKAGE_ZIP_BYTES),
						})}
					</span>
				</div>
				<div className={stack({ gap: 1 })}>
					<Checkbox
						label={t("dashboard.form.agreeLabel")}
						checked={state.agree}
						onChange={(event) => {
							patch({ agree: event.target.checked });
							if (event.target.checked) patch({ agreeError: null });
						}}
					/>
					<p className={s.muted}>
						<Trans
							i18nKey="dashboard.form.agreeHint"
							ns="web"
							components={{
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								1: <a className={s.link} href="/submission" />,
								// biome-ignore lint/a11y/useAnchorContent: link text is injected by <Trans>
								2: <a className={s.link} href="/terms" />,
							}}
						/>
					</p>
					{state.agreeError ? (
						<span className={fieldErrorStyle}>{state.agreeError}</span>
					) : null}
				</div>
				<div className={cluster({ gap: 2 })}>
					<Button type="submit" variant="default" disabled={state.pending}>
						{state.pending
							? t("dashboard.update.submitting")
							: t("dashboard.update.submit")}
					</Button>
				</div>
				<ActionError message={state.error} />
				<ActionNotice message={state.notice} />
			</form>
		</div>
	);
}

/**
 * Cleanup retry for a revoked package (Issue #1037). Re-revoking an
 * already-revoked package is the contract's idempotent retry path: the
 * status flip is skipped and only the physical archive collection
 * re-runs, reporting `archiveCleanup` again. The button stays available
 * after a reload because the list always renders revoked rows — no
 * client-side state is required to keep recovery reachable.
 */
function CleanupRetry({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	const handleRetry = async () => {
		setPending(true);
		setError(null);
		setNotice(null);
		try {
			const result = await publisher.revokePackage(pkg.packageId);
			onChanged(result);
			// Only an explicit "complete" earns the success copy; "incomplete"
			// surfaces through the parent warning and a missing field (older
			// backend) is never reported as a finished cleanup.
			if (result.archiveCleanup === "complete") {
				setNotice(t("dashboard.cleanup.complete"));
			}
		} catch (cause) {
			setError(describeApiError(t, cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<div className={stack({ gap: 2 })}>
			<p className={s.muted}>{t("dashboard.cleanup.revokedNote")}</p>
			<div>
				<Button
					type="button"
					variant="outline"
					onClick={handleRetry}
					disabled={pending}
				>
					{pending
						? t("dashboard.cleanup.retrying")
						: t("dashboard.cleanup.retry")}
				</Button>
			</div>
			<ActionError message={error} />
			<ActionNotice message={notice} />
		</div>
	);
}

/**
 * Status-gated action set for one package. `revoked` is terminal for
 * publishing but stays actionable for archive-cleanup retry; `draft` may
 * publish or attach a GitHub source; `published` may replace its ZIP
 * archive, attach a GitHub source, or be revoked. A `github-release`
 * package has no ZIP archive path (`PUT …/archive` rejects it
 * server-side), so its update action is the GitHub sync form, not the
 * archive update form.
 */
export function PackageActions({
	pkg,
	publisher,
	onChanged,
	canPublishListings,
	updateOpen,
	updateId,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
	canPublishListings: boolean;
	updateOpen: boolean;
	updateId: string;
}) {
	const { t } = useTranslation("web");
	// `archiveCleanup: "incomplete"` reported by any action on this row.
	// Kept here (not in the leaf buttons) so the warning survives the
	// status flip that unmounts e.g. RevokeButton.
	const [cleanupIncomplete, setCleanupIncomplete] = useState(false);

	const handleChanged = (record: PackageRecord) => {
		const cleanup = (record as PackageActionResult).archiveCleanup;
		if (cleanup !== undefined) {
			setCleanupIncomplete(cleanup === "incomplete");
		}
		onChanged(record);
	};

	if (pkg.status === "revoked") {
		return (
			<div className={stack({ gap: 2 })}>
				<ActionWarning
					message={
						cleanupIncomplete ? t("dashboard.cleanup.incompleteWarning") : null
					}
				/>
				<CleanupRetry
					pkg={pkg}
					publisher={publisher}
					onChanged={handleChanged}
				/>
			</div>
		);
	}
	const githubSourced = pkg.source?.kind === "github-release";
	// External canonical listings carry no archive and no GitHub source —
	// their update path is PUT …/listing, and publish/revoke still apply.
	const isListing = pkg.listing !== undefined;
	// Third-party listings cannot carry author links (Issue #1190) — the
	// server rejects the write, so the editor is hidden up front.
	const linksAllowed =
		!isListing ||
		(canPublishListings && pkg.listing?.relation !== "third-party");
	return (
		<div className={stack({ gap: 3 })}>
			<ActionWarning
				message={
					cleanupIncomplete ? t("dashboard.cleanup.incompleteWarning") : null
				}
			/>
			{pkg.status === "draft" &&
			!githubSourced &&
			(!isListing || canPublishListings) ? (
				<PublishButton
					pkg={pkg}
					publisher={publisher}
					onChanged={handleChanged}
				/>
			) : null}
			{pkg.status === "published" && !githubSourced && !isListing ? (
				<UpdateArchiveForm
					pkg={pkg}
					publisher={publisher}
					onChanged={handleChanged}
					open={updateOpen}
					id={updateId}
				/>
			) : null}
			{isListing && canPublishListings ? (
				<details className={stack({ gap: 2 })}>
					<summary className={s.body}>
						{t("dashboard.listing.editToggle")}
					</summary>
					<ListingForm
						key={`${pkg.packageId}:${pkg.version ?? ""}:${pkg.updatedAt}`}
						pkg={pkg}
						publisher={publisher}
						onChanged={handleChanged}
					/>
				</details>
			) : null}
			{!isListing ? (
				<GitHubSourceForm
					pkg={pkg}
					publisher={publisher}
					onChanged={handleChanged}
				/>
			) : null}
			{linksAllowed ? <WorkLinksForm pkg={pkg} publisher={publisher} /> : null}
			{pkg.status === "published" ? (
				<section className={stack({ gap: 2, align: "stretch" })}>
					<h2 className={sectionHeading}>
						{t("dashboard.workspace.listingVisibility")}
					</h2>
					<p className={s.muted}>
						{t("dashboard.workspace.listingVisibilityHint")}
					</p>
					<RevokeButton
						pkg={pkg}
						publisher={publisher}
						onChanged={handleChanged}
					/>
				</section>
			) : null}
		</div>
	);
}
