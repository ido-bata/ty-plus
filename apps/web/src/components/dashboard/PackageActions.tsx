import type { PackageRecord } from "@ty-plus/catalog";
import { Button, Checkbox, Input, Notice } from "@ty-plus/ui";
import { useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import type { PublisherClient } from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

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
			setNotice(t("dashboard.github.saved"));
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
	const panelId = useId();
	const [open, setOpen] = useState(false);
	const [attested, setAttested] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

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
			<div>
				<Button
					type="button"
					variant="danger"
					aria-expanded={open}
					aria-controls={panelId}
					onClick={() => setOpen((value) => !value)}
				>
					{open ? t("dashboard.revoke.cancel") : t("dashboard.revoke.open")}
				</Button>
			</div>
			{open ? (
				<div id={panelId} className={confirmPanel}>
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
 * Status-gated action set for one package. `revoked` is terminal and gets
 * no actions; `draft` may publish or attach a GitHub source; `published`
 * may attach a GitHub source or be revoked. A `github-release` draft has
 * no ZIP archive path (`PUT …/archive` rejects it server-side), so its
 * publish action is the GitHub sync form, not the archive publish button.
 */
export function PackageActions({
	pkg,
	publisher,
	onChanged,
}: {
	pkg: PackageRecord;
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
}) {
	if (pkg.status === "revoked") return null;
	const githubSourced = pkg.source?.kind === "github-release";
	return (
		<div className={stack({ gap: 3 })}>
			{pkg.status === "draft" && !githubSourced ? (
				<PublishButton pkg={pkg} publisher={publisher} onChanged={onChanged} />
			) : null}
			<GitHubSourceForm pkg={pkg} publisher={publisher} onChanged={onChanged} />
			{pkg.status === "published" ? (
				<RevokeButton pkg={pkg} publisher={publisher} onChanged={onChanged} />
			) : null}
		</div>
	);
}
