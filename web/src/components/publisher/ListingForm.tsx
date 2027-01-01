import {
	CATALOG_CONTENT_ID_PATTERN,
	type CatalogCompatibility,
	type CatalogContentType,
	type ExternalListing,
	type ListingCreateRequest,
	type ListingLookupResponse,
	PACKAGE_SEMVER_PATTERN,
	type PackageRecord,
} from "@ty-plus/catalog";
import {
	Button,
	Checkbox,
	fieldErrorClass,
	fieldGroupClass,
	Input,
	ListSelect,
	Notice,
	Surface,
	Textarea,
} from "@ty-plus/ui";
import { useId, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import type { PublisherClient } from "../../lib/api/publisher";
import { suggestNextVersion } from "../../lib/version";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";

const CONTENT_TYPES: CatalogContentType[] = [
	"preset",
	"script",
	"plugin",
	"footage",
];

const HTTPS_URL_RE = /^https:\/\//;

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: { base: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
	gap: "0.75rem",
});

interface ListingFormState {
	contentId: string;
	version: string;
	type: CatalogContentType;
	title: string;
	description: string;
	category: string;
	tags: string;
	platforms: string;
	relation: "author" | "third-party";
	originalAuthor: string;
	authorUrl: string;
	presenterName: string;
	presenterUrl: string;
	canonicalUrl: string;
	purpose: string;
	supportedVersions: string;
	targetLabel: string;
	targetUrl: string;
	targetEnv: string;
	targetInstallNotes: string;
	licenseId: string;
	licenseName: string;
	licenseUrl: string;
	appliesToSource: boolean;
	appliesToBinary: boolean;
	/**
	 * Not editable in the form; carried through so a listing PUT does not
	 * drop a stored `compatibility` block (Issue #1196).
	 */
	compatibility?: CatalogCompatibility;
}

const INITIAL_FORM: ListingFormState = {
	contentId: "",
	version: "1.0.0",
	type: "script",
	title: "",
	description: "",
	category: "",
	tags: "",
	platforms: "after-effects",
	relation: "author",
	originalAuthor: "",
	authorUrl: "",
	presenterName: "",
	presenterUrl: "",
	canonicalUrl: "",
	purpose: "",
	supportedVersions: "",
	targetLabel: "",
	targetUrl: "",
	targetEnv: "",
	targetInstallNotes: "",
	licenseId: "",
	licenseName: "",
	licenseUrl: "",
	appliesToSource: false,
	appliesToBinary: false,
};

type FieldKey = keyof ListingFormState;
type FieldErrors = Partial<Record<FieldKey | "form" | "agree", string>>;

function splitList(value: string): string[] {
	return value
		.split(",")
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

function httpsUrl(value: string): string | undefined {
	const trimmed = value.trim();
	return trimmed.length > 0 && HTTPS_URL_RE.test(trimmed) ? trimmed : undefined;
}

/** Prefill the form from an existing listing package (edit mode). */
function formFromPackage(pkg: PackageRecord): ListingFormState {
	const listing = pkg.listing;
	const meta = pkg.listingMeta;
	const target = listing?.targets[0];
	return {
		...INITIAL_FORM,
		contentId: pkg.contentId,
		// A published listing PUT must carry a greater SemVer; prefill the
		// next patch so the default submission is valid (Issue #1196).
		version:
			pkg.status === "published"
				? suggestNextVersion(pkg.version)
				: pkg.version,
		type: pkg.type,
		title: pkg.title,
		description: meta?.description ?? "",
		category: meta?.category ?? "",
		tags: meta?.tags?.join(", ") ?? "",
		platforms: meta?.platforms.join(", ") ?? INITIAL_FORM.platforms,
		compatibility: meta?.compatibility,
		relation: listing?.relation ?? "author",
		originalAuthor: listing?.originalAuthor ?? "",
		authorUrl: listing?.authorUrl ?? "",
		presenterName: listing?.presenterName ?? "",
		presenterUrl: listing?.presenterUrl ?? "",
		canonicalUrl: listing?.canonicalUrl ?? "",
		purpose: listing?.purpose ?? "",
		supportedVersions: listing?.supportedVersions ?? "",
		targetLabel: target?.label ?? "",
		targetUrl: target?.url ?? "",
		// ast-grep-ignore: tsx-registered-long-form-token -- wire field name (external contract)
		targetEnv: target?.environment ?? "",
		targetInstallNotes: target?.installNotes ?? "",
		licenseId: listing?.license.id ?? "",
		licenseName: listing?.license.name ?? "",
		licenseUrl: listing?.license.url ?? "",
		appliesToSource: listing?.license.appliesToSource ?? false,
		appliesToBinary: listing?.license.appliesToBinary ?? false,
	};
}

function buildListingPayload(
	form: ListingFormState,
	pkg?: PackageRecord,
): ExternalListing {
	const licenseName = form.licenseName.trim();
	const licenseUrl = form.licenseUrl.trim();
	const authorUrl = httpsUrl(form.authorUrl);
	const presenterUrl = httpsUrl(form.presenterUrl);
	const targetLabel = form.targetLabel.trim();
	const targetEnv = form.targetEnv.trim();
	const targetInstallNotes = form.targetInstallNotes.trim();
	return {
		canonicalUrl: form.canonicalUrl.trim(),
		relation: form.relation,
		originalAuthor: form.originalAuthor.trim(),
		...(authorUrl ? { authorUrl } : {}),
		...(form.presenterName.trim().length > 0
			? { presenterName: form.presenterName.trim() }
			: {}),
		...(presenterUrl ? { presenterUrl } : {}),
		purpose: form.purpose.trim(),
		...(form.supportedVersions.trim().length > 0
			? { supportedVersions: form.supportedVersions.trim() }
			: {}),
		targets: [
			{
				...(targetLabel.length > 0 ? { label: targetLabel } : {}),
				url: form.targetUrl.trim(),
				...(targetEnv.length > 0
					? // ast-grep-ignore: tsx-registered-long-form-token -- wire field name (external contract)
						{ environment: targetEnv }
					: {}),
				...(targetInstallNotes.length > 0
					? { installNotes: targetInstallNotes }
					: {}),
			},
			...(pkg?.listing?.targets.slice(1) ?? []),
		],
		license: {
			id: form.licenseId.trim(),
			...(licenseName.length > 0 ? { name: licenseName } : {}),
			...(licenseUrl.length > 0 ? { url: licenseUrl } : {}),
			...(form.appliesToSource ||
			pkg?.listing?.license.appliesToSource !== undefined
				? { appliesToSource: form.appliesToSource }
				: {}),
			...(form.appliesToBinary ||
			pkg?.listing?.license.appliesToBinary !== undefined
				? { appliesToBinary: form.appliesToBinary }
				: {}),
		},
		...(pkg
			? pkg.listing?.tags !== undefined
				? { tags: pkg.listing.tags }
				: {}
			: splitList(form.tags).length > 0
				? { tags: splitList(form.tags) }
				: {}),
	};
}

function buildCreateRequest(
	form: ListingFormState,
	pkg?: PackageRecord,
): ListingCreateRequest {
	const category = form.category.trim();
	const tags =
		form.tags === pkg?.listingMeta?.tags?.join(", ")
			? pkg.listingMeta.tags
			: splitList(form.tags);
	const platforms =
		form.platforms === pkg?.listingMeta?.platforms.join(", ")
			? pkg.listingMeta.platforms
			: splitList(form.platforms);
	return {
		contentId: form.contentId.trim(),
		version: form.version.trim(),
		type: form.type,
		title: form.title.trim(),
		description: form.description.trim(),
		...(category.length > 0 ? { category } : {}),
		...(tags !== undefined &&
		(tags.length > 0 || pkg?.listingMeta?.tags !== undefined)
			? { tags }
			: {}),
		platforms,
		...(form.compatibility ? { compatibility: form.compatibility } : {}),
		listing: buildListingPayload(form, pkg),
	};
}

interface ListingFieldsProps {
	form: ListingFormState;
	editing: boolean;
	fieldErrors: FieldErrors;
	setField: (
		key: FieldKey,
	) => (
		event:
			| React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
			| React.ChangeEvent<HTMLSelectElement>,
	) => void;
	setForm: React.Dispatch<React.SetStateAction<ListingFormState>>;
}

function ListingFields({
	form,
	editing,
	fieldErrors,
	setField,
	setForm,
}: ListingFieldsProps) {
	const { t } = useTranslation("web");
	const descriptionId = useId();
	const purposeId = useId();
	return (
		<>
			<div className={fieldGrid}>
				{!editing ? (
					<>
						<Input
							label={t("dashboard.form.contentIdLabel")}
							name="contentId"
							value={form.contentId}
							onChange={setField("contentId")}
							error={fieldErrors.contentId}
							autoComplete="off"
							spellCheck={false}
						/>
						<span className={s.muted}>{t("dashboard.form.contentIdHint")}</span>
					</>
				) : null}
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
				<div className={fieldGroupClass}>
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
			<div className={fieldGroupClass}>
				<label htmlFor={descriptionId}>
					{t("dashboard.form.descriptionLabel")}
				</label>
				<Textarea
					id={descriptionId}
					name="description"
					value={form.description}
					onChange={setField("description")}
					required
					rows={3}
				/>
				{fieldErrors.description ? (
					<span className={fieldErrorClass}>{fieldErrors.description}</span>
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
			</div>
			<div className={fieldGrid}>
				<div className={fieldGroupClass}>
					<span>{t("dashboard.listing.relationLabel")}</span>
					<ListSelect
						aria-label={t("dashboard.listing.relationLabel")}
						value={form.relation}
						onChange={(value) =>
							setForm((prev) => ({
								...prev,
								relation: value as "author" | "third-party",
							}))
						}
						options={[
							{
								value: "author",
								label: t("dashboard.listing.relationAuthor"),
							},
							{
								value: "third-party",
								label: t("dashboard.listing.relationThirdParty"),
							},
						]}
					/>
				</div>
				<Input
					label={t("dashboard.listing.originalAuthorLabel")}
					name="originalAuthor"
					value={form.originalAuthor}
					onChange={setField("originalAuthor")}
					required
					error={fieldErrors.originalAuthor}
				/>
				<Input
					label={t("dashboard.listing.authorUrlLabel")}
					name="authorUrl"
					value={form.authorUrl}
					onChange={setField("authorUrl")}
					error={fieldErrors.authorUrl}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.presenterNameLabel")}
					name="presenterName"
					value={form.presenterName}
					onChange={setField("presenterName")}
					autoComplete="off"
				/>
				<Input
					label={t("dashboard.listing.presenterUrlLabel")}
					name="presenterUrl"
					value={form.presenterUrl}
					onChange={setField("presenterUrl")}
					error={fieldErrors.presenterUrl}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.canonicalUrlLabel")}
					name="canonicalUrl"
					value={form.canonicalUrl}
					onChange={setField("canonicalUrl")}
					required
					error={fieldErrors.canonicalUrl}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
			<div className={fieldGroupClass}>
				<label htmlFor={purposeId}>{t("dashboard.listing.purposeLabel")}</label>
				<Textarea
					id={purposeId}
					name="purpose"
					value={form.purpose}
					onChange={setField("purpose")}
					required
					rows={2}
				/>
				{fieldErrors.purpose ? (
					<span className={fieldErrorClass}>{fieldErrors.purpose}</span>
				) : null}
			</div>
			<div className={fieldGrid}>
				<Input
					label={t("dashboard.listing.supportedVersionsLabel")}
					name="supportedVersions"
					value={form.supportedVersions}
					onChange={setField("supportedVersions")}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.targetLabel")}
					name="targetLabel"
					value={form.targetLabel}
					onChange={setField("targetLabel")}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.targetUrlLabel")}
					name="targetUrl"
					value={form.targetUrl}
					onChange={setField("targetUrl")}
					required
					error={fieldErrors.targetUrl}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.targetEnvironmentLabel")}
					name="targetEnv"
					value={form.targetEnv}
					onChange={setField("targetEnv")}
					autoComplete="off"
					spellCheck={false}
				/>
				<Input
					label={t("dashboard.listing.targetInstallNotesLabel")}
					name="targetInstallNotes"
					value={form.targetInstallNotes}
					onChange={setField("targetInstallNotes")}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
			<div className={fieldGrid}>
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
					label={t("dashboard.form.licenseUrlLabel")}
					name="licenseUrl"
					value={form.licenseUrl}
					onChange={setField("licenseUrl")}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
			<div className={stack({ gap: 1 })}>
				<Checkbox
					label={t("dashboard.listing.licenseAppliesToSource")}
					checked={form.appliesToSource}
					onChange={(event) =>
						setForm((prev) => ({
							...prev,
							appliesToSource: event.target.checked,
						}))
					}
				/>
				<Checkbox
					label={t("dashboard.listing.licenseAppliesToBinary")}
					checked={form.appliesToBinary}
					onChange={(event) =>
						setForm((prev) => ({
							...prev,
							appliesToBinary: event.target.checked,
						}))
					}
				/>
			</div>
		</>
	);
}

/**
 * External canonical listing form (Issue #1188). Create mode registers a
 * draft via `POST /publisher/v1/listings`; edit mode replaces the listing
 * package's metadata + payload via `PUT …/listing`. In both modes the
 * submission records a consent record server-side, so the rights/terms
 * attestation is required.
 */
export function ListingForm({
	publisher,
	onChanged,
	pkg,
}: {
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
	/** When set, the form edits this listing package instead of creating. */
	pkg?: PackageRecord;
}) {
	const { t } = useTranslation("web");
	const editing = pkg !== undefined;
	const [form, setForm] = useState<ListingFormState>(() =>
		pkg ? formFromPackage(pkg) : INITIAL_FORM,
	);
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [agree, setAgree] = useState(false);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [lookup, setLookup] = useState<ListingLookupResponse | null>(null);
	const [lookupPending, setLookupPending] = useState(false);
	const [lookupError, setLookupError] = useState<string | null>(null);

	const setField =
		(key: FieldKey) =>
		(
			event:
				| React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
				| React.ChangeEvent<HTMLSelectElement>,
		) =>
			setForm((prev) => ({ ...prev, [key]: event.target.value }));

	const validate = (): FieldErrors => {
		const errors: FieldErrors = {};
		if (!editing) {
			const contentId = form.contentId.trim();
			if (contentId.length === 0)
				errors.contentId = t("dashboard.listing.errors.required");
			else if (!CATALOG_CONTENT_ID_PATTERN.test(contentId))
				errors.contentId = t("dashboard.form.errors.contentId");
		}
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
		if (form.originalAuthor.trim().length === 0)
			errors.originalAuthor = t("dashboard.form.errors.required");
		if (!HTTPS_URL_RE.test(form.canonicalUrl.trim()))
			errors.canonicalUrl = t("dashboard.listing.errors.httpsUrl");
		if (form.purpose.trim().length === 0)
			errors.purpose = t("dashboard.form.errors.required");
		if (!HTTPS_URL_RE.test(form.targetUrl.trim()))
			errors.targetUrl = t("dashboard.listing.errors.httpsUrl");
		if (form.licenseId.trim().length === 0)
			errors.licenseId = t("dashboard.form.errors.required");
		for (const key of ["authorUrl", "presenterUrl"] as const) {
			const value = form[key].trim();
			if (value.length > 0 && !HTTPS_URL_RE.test(value)) {
				errors[key] = t("dashboard.listing.errors.httpsUrl");
			}
		}
		if (!agree) errors.agree = t("dashboard.form.errors.agree");
		return errors;
	};

	/**
	 * Dedupe probe (Issue #1188): asks the publisher whether the canonical
	 * URL already backs another listing. In edit mode the package's own
	 * match is filtered out — it is the entry being revised, not a
	 * conflict.
	 */
	const runLookup = async () => {
		const url = form.canonicalUrl.trim();
		if (!HTTPS_URL_RE.test(url)) {
			setFieldErrors((prev) => ({
				...prev,
				canonicalUrl: t("dashboard.listing.errors.httpsUrl"),
			}));
			return;
		}
		setLookupPending(true);
		setLookupError(null);
		setLookup(null);
		try {
			const result = await publisher.lookupListing({ url });
			setLookup({
				...result,
				matches: editing
					? result.matches.filter((m) => m.packageId !== pkg.packageId)
					: result.matches,
			});
		} catch (cause) {
			setLookupError(describeApiError(t, cause));
		} finally {
			setLookupPending(false);
		}
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const errors = validate();
		setFieldErrors(errors);
		setSubmitError(null);
		if (Object.keys(errors).length > 0) return;
		setPending(true);
		try {
			const request = buildCreateRequest(form, pkg);
			const record = editing
				? await publisher.updateListing(pkg.packageId, request)
				: await publisher.createListing(request);
			onChanged(record);
			if (!editing) {
				setForm(INITIAL_FORM);
				setAgree(false);
			}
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
				aria-label={t(
					editing
						? "dashboard.listing.editFormLabel"
						: "dashboard.listing.formLabel",
				)}
			>
				<h2 className={s.h3}>
					{editing
						? t("dashboard.listing.editTitle")
						: t("dashboard.listing.title")}
				</h2>
				<p className={s.body}>
					{editing
						? t("dashboard.listing.editLead")
						: t("dashboard.listing.lead")}
				</p>
				<ListingFields
					form={form}
					editing={editing}
					fieldErrors={fieldErrors}
					setField={setField}
					setForm={setForm}
				/>
				<div className={stack({ gap: 1 })}>
					<div>
						<Button
							type="button"
							variant="secondary"
							onClick={runLookup}
							disabled={
								lookupPending || !HTTPS_URL_RE.test(form.canonicalUrl.trim())
							}
						>
							{lookupPending
								? t("dashboard.listing.lookupChecking")
								: t("dashboard.listing.lookupButton")}
						</Button>
					</div>
					{lookupError ? (
						<Notice tone="error" role="alert">
							{lookupError}
						</Notice>
					) : null}
					{lookup ? (
						lookup.matches.length === 0 ? (
							<p className={s.muted}>{t("dashboard.listing.lookupNone")}</p>
						) : (
							<Notice tone="warning">
								<p>{t("dashboard.listing.lookupFound")}</p>
								<ul>
									{lookup.matches.map((match) => (
										<li key={match.contentId}>
											{match.title ?? match.contentId}
											{match.manageable
												? ` — ${t("dashboard.listing.lookupManageable")}`
												: ""}
										</li>
									))}
								</ul>
							</Notice>
						)
					) : null}
				</div>
				<div className={stack({ gap: 1 })}>
					<Checkbox
						label={t("dashboard.form.agreeLabel")}
						checked={agree}
						onChange={(event) => setAgree(event.target.checked)}
					/>
					<p className={s.muted}>
						<Trans
							i18nKey="dashboard.listing.agreeHint"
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
						<span className={fieldErrorClass}>{fieldErrors.agree}</span>
					) : null}
				</div>
				<div className={cluster({ gap: 2 })}>
					<Button type="submit" variant="primary" disabled={pending}>
						{pending
							? t(
									editing
										? "dashboard.listing.saving"
										: "dashboard.listing.submitting",
								)
							: t(
									editing
										? "dashboard.listing.save"
										: "dashboard.listing.submit",
								)}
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
