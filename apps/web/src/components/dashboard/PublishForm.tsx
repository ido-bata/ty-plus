import {
	CATALOG_CONTENT_ID_PATTERN,
	type CatalogContentType,
	PACKAGE_SEMVER_PATTERN,
	type PackageCreateRequest,
	type PackageRecord,
} from "@ty-plus/catalog";
import {
	Button,
	Checkbox,
	Input,
	ListSelect,
	Notice,
	SegmentedControl,
	Surface,
	Textarea,
} from "@ty-plus/ui";
import { useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import { isApiError } from "../../lib/api/http";
import {
	formatByteSize,
	validatePackageZip,
} from "../../lib/api/package-archive";
import type {
	PackageActionResult,
	PublisherClient,
} from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

const CONTENT_TYPES: CatalogContentType[] = [
	"preset",
	"script",
	"plugin",
	"footage",
];

const GITHUB_REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

type SourceMode = "zip" | "github";

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
	gap: "0.75rem",
});

const fieldLabel = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
	fontSize: "xs",
	fontWeight: "medium",
	textTransform: "uppercase",
	letterSpacing: "wide",
	color: "text.muted",
});

const fieldError = css({
	fontSize: "xs",
	color: "status.error",
	textTransform: "none",
	letterSpacing: "normal",
});

interface FormState {
	contentId: string;
	version: string;
	type: CatalogContentType;
	title: string;
	description: string;
	category: string;
	tags: string;
	platforms: string;
	licenseId: string;
	licenseName: string;
	minAppVersion: string;
	maxAppVersion: string;
}

const INITIAL_FORM: FormState = {
	contentId: "",
	version: "",
	type: "plugin",
	title: "",
	description: "",
	category: "",
	tags: "",
	platforms: "",
	licenseId: "",
	licenseName: "",
	minAppVersion: "",
	maxAppVersion: "",
};

type FieldKey = keyof FormState;
type FieldErrors = Partial<
	Record<FieldKey | "archive" | "repo" | "agree" | "form", string>
>;

function splitList(value: string): string[] {
	return value
		.split(",")
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

function buildCreateRequest(form: FormState): PackageCreateRequest {
	const licenseName = form.licenseName.trim();
	const minAppVersion = form.minAppVersion.trim();
	const maxAppVersion = form.maxAppVersion.trim();
	const category = form.category.trim();
	const tags = splitList(form.tags);
	return {
		contentId: form.contentId.trim(),
		version: form.version.trim(),
		type: form.type,
		title: form.title.trim(),
		description: form.description.trim(),
		...(category.length > 0 ? { category } : {}),
		...(tags.length > 0 ? { tags } : {}),
		platforms: splitList(form.platforms),
		...(minAppVersion.length > 0 || maxAppVersion.length > 0
			? {
					compatibility: {
						...(minAppVersion.length > 0 ? { minAppVersion } : {}),
						...(maxAppVersion.length > 0 ? { maxAppVersion } : {}),
					},
				}
			: {}),
		license: {
			id: form.licenseId.trim(),
			...(licenseName.length > 0 ? { name: licenseName } : {}),
		},
	};
}

interface MetadataFieldsProps {
	form: FormState;
	fieldErrors: FieldErrors;
	setField: (
		key: FieldKey,
	) => (
		event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
	) => void;
	onTypeChange: (type: CatalogContentType) => void;
}

function MetadataFields({
	form,
	fieldErrors,
	setField,
	onTypeChange,
}: MetadataFieldsProps) {
	const { t } = useTranslation("web");
	return (
		<>
			<div className={fieldGrid}>
				<Input
					label={t("dashboard.form.contentIdLabel")}
					name="contentId"
					value={form.contentId}
					onChange={setField("contentId")}
					required
					error={fieldErrors.contentId}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.form.versionLabel")}
					name="version"
					value={form.version}
					onChange={setField("version")}
					required
					error={fieldErrors.version}
					autoComplete="off"
					spellCheck={false}
				/>
				<div className={fieldLabel}>
					<span>{t("dashboard.form.typeLabel")}</span>
					<ListSelect
						aria-label={t("dashboard.form.typeLabel")}
						value={form.type}
						onChange={(value) => onTypeChange(value as CatalogContentType)}
						options={CONTENT_TYPES.map((type) => ({
							value: type,
							label: t(`dashboard.form.types.${type}`),
						}))}
					/>
				</div>
				<Input
					label={t("dashboard.form.titleLabel")}
					name="title"
					value={form.title}
					onChange={setField("title")}
					required
					error={fieldErrors.title}
				/>
			</div>
			<div className={fieldLabel}>
				<label htmlFor="dashboard-form-description">
					{t("dashboard.form.descriptionLabel")}
				</label>
				<Textarea
					id="dashboard-form-description"
					name="description"
					value={form.description}
					onChange={setField("description")}
					required
					rows={3}
				/>
				{fieldErrors.description ? (
					<span className={fieldError}>{fieldErrors.description}</span>
				) : null}
			</div>
			<div className={fieldGrid}>
				<Input
					label={t("dashboard.form.categoryLabel")}
					name="category"
					value={form.category}
					onChange={setField("category")}
					autoComplete="off"
				/>
				<Input
					label={t("dashboard.form.tagsLabel")}
					name="tags"
					value={form.tags}
					onChange={setField("tags")}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.form.platformsLabel")}
					name="platforms"
					value={form.platforms}
					onChange={setField("platforms")}
					required
					error={fieldErrors.platforms}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.form.licenseIdLabel")}
					name="licenseId"
					value={form.licenseId}
					onChange={setField("licenseId")}
					required
					error={fieldErrors.licenseId}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.form.licenseNameLabel")}
					name="licenseName"
					value={form.licenseName}
					onChange={setField("licenseName")}
					autoComplete="off"
				/>
				<Input
					label={t("dashboard.form.minAppVersionLabel")}
					name="minAppVersion"
					value={form.minAppVersion}
					onChange={setField("minAppVersion")}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.form.maxAppVersionLabel")}
					name="maxAppVersion"
					value={form.maxAppVersion}
					onChange={setField("maxAppVersion")}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
		</>
	);
}

interface SourceFieldsProps {
	sourceMode: SourceMode;
	githubRepo: string;
	githubTag: string;
	onGitHubRepo: (value: string) => void;
	onGitHubTag: (value: string) => void;
	archiveRef: React.RefObject<File | null>;
	publishNow: boolean;
	onPublishNow: (value: boolean) => void;
	fieldErrors: FieldErrors;
}

function SourceFields({
	sourceMode,
	githubRepo,
	githubTag,
	onGitHubRepo,
	onGitHubTag,
	archiveRef,
	publishNow,
	onPublishNow,
	fieldErrors,
}: SourceFieldsProps) {
	const { t } = useTranslation("web");
	return (
		<>
			{sourceMode === "github" ? (
				<div className={fieldGrid}>
					<Input
						label={t("dashboard.github.repoLabel")}
						name="githubRepo"
						value={githubRepo}
						onChange={(event) => onGitHubRepo(event.target.value)}
						required
						pattern={GITHUB_REPO_PATTERN.source}
						error={fieldErrors.repo}
						autoComplete="off"
						spellCheck={false}
					/>
					<div className={stack({ gap: 1 })}>
						<Input
							label={t("dashboard.github.tagLabel")}
							name="githubTag"
							value={githubTag}
							onChange={(event) => onGitHubTag(event.target.value)}
							autoComplete="off"
							spellCheck={false}
						/>
						<span className={s.muted}>
							{t("dashboard.github.tagLatestHint")}
						</span>
					</div>
				</div>
			) : null}
			{sourceMode === "zip" ? (
				<div className={fieldLabel}>
					<label htmlFor="dashboard-form-archive">
						{t("dashboard.form.archiveLabel")}
					</label>
					<Input
						id="dashboard-form-archive"
						type="file"
						name="archive"
						accept=".zip,application/zip"
						onChange={(event) => {
							archiveRef.current = event.target.files?.[0] ?? null;
						}}
					/>
					<span className={s.muted}>
						{t("dashboard.form.archiveHint", {
							max: formatByteSize(50 * 1024 * 1024),
						})}
					</span>
					{fieldErrors.archive ? (
						<span className={fieldError}>{fieldErrors.archive}</span>
					) : null}
				</div>
			) : null}
			{sourceMode === "zip" ? (
				<Checkbox
					label={t("dashboard.form.publishNowLabel")}
					checked={publishNow}
					onChange={(event) => onPublishNow(event.target.checked)}
				/>
			) : null}
		</>
	);
}

/**
 * Publish form with two equivalent source entry points (Issue #1029):
 *
 * - `zip`: create the draft package, upload the archive bytes
 *   (`PUT …/archive`), and optionally publish immediately. The ZIP must
 *   contain a `ty-plus.manifest.json` consistent with these fields — the
 *   server performs the authoritative validation.
 * - `github`: create the draft package, then `POST …/source/github` with
 *   `{repo, tag?}`. That endpoint registers the release source, downloads
 *   and verifies the release's ZIP asset, and publishes immediately — no
 *   local archive is involved, so the submit is labelled as a publish.
 *
 * Both paths share the same metadata fields and the rights/policy
 * attestation. When a draft was already created by a failed attempt, the
 * next submit reuses it (matched on `contentId`) instead of creating a
 * duplicate draft.
 */
export function PublishForm({
	publisher,
	onPublished,
}: {
	publisher: PublisherClient;
	onPublished: (record: PackageRecord) => void;
}) {
	const { t } = useTranslation("web");
	const [form, setForm] = useState<FormState>(INITIAL_FORM);
	const archiveRef = useRef<File | null>(null);
	const [sourceMode, setSourceMode] = useState<SourceMode>("zip");
	const [githubRepo, setGitHubRepo] = useState("");
	const [githubTag, setGitHubTag] = useState("");
	const [publishNow, setPublishNow] = useState(false);
	const [agree, setAgree] = useState(false);
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [cleanupIncomplete, setCleanupIncomplete] = useState(false);
	const [pending, setPending] = useState(false);
	// Draft created by an earlier failed attempt; reused on retry so a
	// resubmit never creates a meaningless duplicate package.
	const [pendingDraft, setPendingDraft] = useState<PackageRecord | null>(null);
	const pendingDraftRef = useRef<PackageRecord | null>(null);

	const setField =
		(key: FieldKey) =>
		(event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
			setForm((prev) => ({ ...prev, [key]: event.target.value }));

	const validate = (): FieldErrors => {
		const errors: FieldErrors = {};
		if (form.contentId.trim().length === 0)
			errors.contentId = t("dashboard.form.errors.required");
		else if (!CATALOG_CONTENT_ID_PATTERN.test(form.contentId.trim()))
			errors.contentId = t("dashboard.form.errors.contentId");
		if (form.version.trim().length === 0)
			errors.version = t("dashboard.form.errors.required");
		else if (!PACKAGE_SEMVER_PATTERN.test(form.version.trim()))
			errors.version = t("dashboard.form.errors.version");
		if (form.title.trim().length === 0)
			errors.title = t("dashboard.form.errors.required");
		if (form.description.trim().length === 0)
			errors.description = t("dashboard.form.errors.required");
		if (splitList(form.platforms).length === 0)
			errors.platforms = t("dashboard.form.errors.required");
		if (form.licenseId.trim().length === 0)
			errors.licenseId = t("dashboard.form.errors.required");
		if (sourceMode === "github") {
			if (githubRepo.trim().length === 0)
				errors.repo = t("dashboard.form.errors.required");
			else if (!GITHUB_REPO_PATTERN.test(githubRepo.trim()))
				errors.repo = t("dashboard.github.repoInvalid");
		} else {
			const zipIssue = validatePackageZip(archiveRef.current);
			if (zipIssue === "missing")
				errors.archive = t("dashboard.form.errors.archiveRequired");
			else if (zipIssue === "wrong_type")
				errors.archive = t("dashboard.form.errors.archiveType");
			else if (zipIssue === "empty")
				errors.archive = t("dashboard.form.errors.archiveEmpty");
			else if (zipIssue === "too_large")
				errors.archive = t("dashboard.form.errors.archiveTooLarge", {
					max: formatByteSize(50 * 1024 * 1024),
				});
		}
		if (!agree) errors.agree = t("dashboard.form.errors.agree");
		return errors;
	};

	const rememberDraft = (record: PackageRecord) => {
		pendingDraftRef.current = record;
		setPendingDraft(record);
	};

	/**
	 * Return the draft this submission works on: reuse the draft a failed
	 * attempt already created when the contentId still matches, otherwise
	 * create a fresh one.
	 */
	const ensureDraft = async (): Promise<PackageRecord> => {
		const existing = pendingDraftRef.current;
		if (existing && existing.contentId === form.contentId.trim()) {
			return existing;
		}
		const created = await publisher.createPackage(buildCreateRequest(form));
		rememberDraft(created);
		return created;
	};

	const submitZipUpload = async (): Promise<PackageActionResult> => {
		const archiveFile = archiveRef.current;
		// validate() rejects a missing archive before submit, so this is
		// unreachable; keep a slug message to stay out of the prose scan.
		if (!archiveFile) {
			throw new Error("archive_file_missing");
		}
		const draft = await ensureDraft();
		let record = await publisher.uploadArchive(draft.packageId, archiveFile);
		if (publishNow) {
			record = await publisher.publishPackage(draft.packageId);
		}
		return record;
	};

	const submitGitHubRelease = async (): Promise<PackageActionResult> => {
		const draft = await ensureDraft();
		const trimmedTag = githubTag.trim();
		return publisher.registerGitHubSource(draft.packageId, {
			repo: githubRepo.trim(),
			...(trimmedTag.length > 0 ? { tag: trimmedTag } : {}),
		});
	};

	const describeSubmitError = (cause: unknown): string => {
		// A 404 on the GitHub path means the release lookup failed; the
		// generic package-not-found copy would be misleading here.
		if (sourceMode === "github" && isApiError(cause) && cause.status === 404) {
			return t("dashboard.form.errors.githubReleaseNotFound");
		}
		return describeApiError(t, cause);
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const errors = validate();
		setFieldErrors(errors);
		setSubmitError(null);
		setCleanupIncomplete(false);
		if (Object.keys(errors).length > 0) return;

		setPending(true);
		try {
			const record =
				sourceMode === "github"
					? await submitGitHubRelease()
					: await submitZipUpload();
			onPublished(record);
			// `archiveCleanup: "incomplete"` means the publish committed but
			// old archive objects survived deletion — warn, never imply a
			// fully clean result (Issue #1030 contract).
			setCleanupIncomplete(record.archiveCleanup === "incomplete");
			setForm(INITIAL_FORM);
			archiveRef.current = null;
			setGitHubRepo("");
			setGitHubTag("");
			setPublishNow(false);
			setAgree(false);
			pendingDraftRef.current = null;
			setPendingDraft(null);
		} catch (cause) {
			// A draft may already exist server-side from this or an earlier
			// attempt; surface it so the list shows the real unpublished
			// state instead of implying nothing was created.
			const draft = pendingDraftRef.current;
			if (draft) onPublished(draft);
			setSubmitError(describeSubmitError(cause));
		} finally {
			setPending(false);
		}
	};

	return (
		<Surface variant="default" padding="md">
			<form
				className={stack({ gap: 3 })}
				onSubmit={handleSubmit}
				aria-label={t("dashboard.form.formLabel")}
			>
				<h2 className={s.h3}>{t("dashboard.form.title")}</h2>
				<p className={s.body}>{t("dashboard.form.lead")}</p>
				<div className={fieldLabel}>
					<span>{t("dashboard.form.sourceLabel")}</span>
					<SegmentedControl
						aria-label={t("dashboard.form.sourceLabel")}
						value={sourceMode}
						onChange={(value) => setSourceMode(value as SourceMode)}
						options={[
							{ value: "zip", label: t("dashboard.form.sourceZip") },
							{
								value: "github",
								label: t("dashboard.form.sourceGitHub"),
							},
						]}
					/>
				</div>
				{sourceMode === "github" ? (
					<p className={s.body}>{t("dashboard.form.githubLead")}</p>
				) : null}
				<MetadataFields
					form={form}
					fieldErrors={fieldErrors}
					setField={setField}
					onTypeChange={(type) => setForm((prev) => ({ ...prev, type }))}
				/>
				<SourceFields
					sourceMode={sourceMode}
					githubRepo={githubRepo}
					githubTag={githubTag}
					onGitHubRepo={setGitHubRepo}
					onGitHubTag={setGitHubTag}
					archiveRef={archiveRef}
					publishNow={publishNow}
					onPublishNow={setPublishNow}
					fieldErrors={fieldErrors}
				/>
				<div className={stack({ gap: 1 })}>
					<Checkbox
						label={t("dashboard.form.agreeLabel")}
						checked={agree}
						onChange={(event) => setAgree(event.target.checked)}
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
					{fieldErrors.agree ? (
						<span className={fieldError}>{fieldErrors.agree}</span>
					) : null}
				</div>
				{pendingDraft ? (
					<p className={s.muted}>{t("dashboard.form.draftRetryHint")}</p>
				) : null}
				<div className={cluster({ gap: 2 })}>
					<Button type="submit" variant="primary" disabled={pending}>
						{pending
							? t(
									sourceMode === "github"
										? "dashboard.form.githubSubmitting"
										: "dashboard.form.submitting",
								)
							: t(
									sourceMode === "github"
										? "dashboard.form.githubSubmit"
										: "dashboard.form.submit",
								)}
					</Button>
				</div>
				{submitError ? (
					<Notice tone="error" role="alert">
						{submitError}
					</Notice>
				) : null}
				{cleanupIncomplete ? (
					<Notice tone="warning" role="status">
						{t("dashboard.cleanup.incompleteWarning")}
					</Notice>
				) : null}
			</form>
		</Surface>
	);
}
