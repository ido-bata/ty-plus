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
	Surface,
	Textarea,
} from "@ty-plus/ui";
import { useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import {
	formatByteSize,
	validatePackageZip,
} from "../../lib/api/package-archive";
import type { PublisherClient } from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

const CONTENT_TYPES: CatalogContentType[] = [
	"preset",
	"script",
	"plugin",
	"footage",
];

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
	Record<FieldKey | "archive" | "agree" | "form", string>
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

/**
 * ZIP-first publish form: creates the draft package, uploads the archive
 * bytes (`PUT …/archive`), and optionally publishes immediately. The ZIP
 * must contain a `ty-plus.manifest.json` consistent with these fields —
 * the server performs the authoritative validation.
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
	const [publishNow, setPublishNow] = useState(false);
	const [agree, setAgree] = useState(false);
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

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
		if (!agree) errors.agree = t("dashboard.form.errors.agree");
		return errors;
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const errors = validate();
		setFieldErrors(errors);
		setSubmitError(null);
		const archiveFile = archiveRef.current;
		if (Object.keys(errors).length > 0 || !archiveFile) return;

		setPending(true);
		try {
			let record = await publisher.createPackage(buildCreateRequest(form));
			record = await publisher.uploadArchive(record.packageId, archiveFile);
			if (publishNow) {
				record = await publisher.publishPackage(record.packageId);
			}
			onPublished(record);
			setForm(INITIAL_FORM);
			archiveRef.current = null;
			setPublishNow(false);
			setAgree(false);
		} catch (cause) {
			setSubmitError(describeApiError(t, cause));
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
							onChange={(value) =>
								setForm((prev) => ({
									...prev,
									type: value as CatalogContentType,
								}))
							}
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
				<Checkbox
					label={t("dashboard.form.publishNowLabel")}
					checked={publishNow}
					onChange={(event) => setPublishNow(event.target.checked)}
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
				<div className={cluster({ gap: 2 })}>
					<Button type="submit" variant="primary" disabled={pending}>
						{pending
							? t("dashboard.form.submitting")
							: t("dashboard.form.submit")}
					</Button>
				</div>
				{submitError ? (
					<Notice tone="error" role="alert">
						{submitError}
					</Notice>
				) : null}
			</form>
		</Surface>
	);
}
