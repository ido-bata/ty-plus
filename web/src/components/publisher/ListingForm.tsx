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
import type { TFunction } from "i18next";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../lib/api/error-message";
import type { PublisherClient } from "../../lib/api/publisher";
import { cluster, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { ListingVersionSection } from "./ListingVersionSection";
import { ListingEditActions } from "./workspace/ListingEditActions";
import { ListingPreviewStep } from "./workspace/ListingPreviewStep";
import { ListingSourceStep } from "./workspace/ListingSourceStep";
import {
	ListingDetailsHeading,
	ListingSourceReadback,
} from "./workspace/ListingSourceSummary";

const CONTENT_TYPES: CatalogContentType[] = [
	"preset",
	"script",
	"plugin",
	"footage",
];
const OPTIONAL_FIELDS = [
	["category", "dashboard.form.categoryLabel"],
	["tags", "dashboard.form.tagsLabel"],
	["authorUrl", "dashboard.listing.authorUrlLabel"],
	["presenterName", "dashboard.listing.presenterNameLabel"],
	["presenterUrl", "dashboard.listing.presenterUrlLabel"],
	["supportedVersions", "dashboard.listing.supportedVersionsLabel"],
	["targetLabel", "dashboard.listing.targetLabel"],
	["targetEnv", "dashboard.listing.targetEnvironmentLabel"],
	["targetInstallNotes", "dashboard.listing.targetInstallNotesLabel"],
	["licenseName", "dashboard.form.licenseNameLabel"],
	["licenseUrl", "dashboard.form.licenseUrlLabel"],
] as const;

const HTTPS_URL_RE = /^https:\/\//;

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		sm: "repeat(2, minmax(0, 1fr))",
	},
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
	// Empty means the upstream version is unknown — a listing never
	// fabricates one (Issue #1208).
	version: "",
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
	if (!HTTPS_URL_RE.test(trimmed)) return undefined;
	try {
		const url = new URL(trimmed);
		return url.protocol === "https:" && url.hostname ? trimmed : undefined;
	} catch {
		return undefined;
	}
}

/** Prefill the form from an existing listing package (edit mode). */
function formFromPackage(pkg: PackageRecord): ListingFormState {
	const listing = pkg.listing;
	const meta = pkg.listingMeta;
	const target = listing?.targets[0];
	return {
		...INITIAL_FORM,
		contentId: pkg.contentId,
		// Corrections keep the recorded work version; an unknown version
		// stays empty rather than gaining a placeholder (Issue #1208).
		version: pkg.version ?? "",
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
		// Omitted version = unknown upstream version (Issue #1208).
		...(form.version.trim().length > 0 ? { version: form.version.trim() } : {}),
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

function validateListing(
	form: ListingFormState,
	editing: boolean,
	checkedUrl: string | null,
	lookup: ListingLookupResponse | null,
	agree: boolean,
	requireConsent: boolean,
	t: TFunction,
): FieldErrors {
	const errors: FieldErrors = {};
	if (!editing) {
		const contentId = form.contentId.trim();
		if (contentId.length === 0)
			errors.contentId = t("dashboard.listing.errors.required");
		else if (!CATALOG_CONTENT_ID_PATTERN.test(contentId))
			errors.contentId = t("dashboard.form.errors.contentId");
	}
	// The version is optional: empty records the upstream version as
	// unknown; a non-empty value must still be SemVer.
	if (
		form.version.trim().length > 0 &&
		!PACKAGE_SEMVER_PATTERN.test(form.version.trim())
	)
		errors.version = t("dashboard.form.errors.version");
	if (form.title.trim().length === 0)
		errors.title = t("dashboard.form.errors.required");
	if (form.description.trim().length === 0)
		errors.description = t("dashboard.form.errors.required");
	if (splitList(form.platforms).length === 0)
		errors.platforms = t("dashboard.form.errors.required");
	if (form.originalAuthor.trim().length === 0)
		errors.originalAuthor = t("dashboard.form.errors.required");
	if (!httpsUrl(form.canonicalUrl))
		errors.canonicalUrl = t("dashboard.listing.errors.httpsUrl");
	if (form.purpose.trim().length === 0)
		errors.purpose = t("dashboard.form.errors.required");
	if (!httpsUrl(form.targetUrl))
		errors.targetUrl = t("dashboard.listing.errors.httpsUrl");
	if (form.licenseId.trim().length === 0)
		errors.licenseId = t("dashboard.form.errors.required");
	for (const key of ["authorUrl", "presenterUrl", "licenseUrl"] as const) {
		const value = form[key].trim();
		if (value.length > 0 && !httpsUrl(value))
			errors[key] = t("dashboard.listing.errors.httpsUrl");
	}
	if (requireConsent && !agree) errors.agree = t("dashboard.form.errors.agree");
	if (
		!editing &&
		(checkedUrl !== form.canonicalUrl.trim() ||
			!lookup ||
			lookup.matches.length > 0)
	)
		errors.form = t("dashboard.workspace.lookupRequired");
	return errors;
}

interface ListingFieldsProps {
	form: ListingFormState;
	editing: boolean;
	lockedSource: boolean;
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
	lockedSource,
	fieldErrors,
	setField,
	setForm,
}: ListingFieldsProps) {
	const { t } = useTranslation("web");
	const descriptionId = useId();
	const purposeId = useId();
	const optionalFields = (
		<div className={stack({ gap: 2, align: "stretch" })}>
			<div className={fieldGrid}>
				{OPTIONAL_FIELDS.map(([key, label]) => (
					<Input
						key={key}
						label={t(label)}
						name={key}
						value={form[key]}
						onChange={setField(key)}
						error={fieldErrors[key]}
						autoComplete="off"
						spellCheck={false}
					/>
				))}
			</div>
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
	);
	return (
		<>
			<div className={fieldGrid}>
				{!editing ? (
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
				) : null}
				<Input
					label={t("dashboard.form.titleLabel")}
					name="title"
					value={form.title}
					onChange={setField("title")}
					required
					error={fieldErrors.title}
				/>
				<Input
					label={t("dashboard.form.versionLabel")}
					name="version"
					value={form.version}
					onChange={setField("version")}
					// Work-version changes are a separate explicit operation
					// (PUT …/version), not a side effect of a listing edit
					// (Issue #1208).
					readOnly={editing}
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
			</div>
			<div className={fieldGroupClass}>
				<label htmlFor={descriptionId}>
					{t("dashboard.form.descriptionLabel")}
				</label>
				<Textarea
					id={descriptionId}
					uiSize={editing ? "md" : "sm"}
					name="description"
					value={form.description}
					onChange={setField("description")}
					required
					rows={editing ? 3 : 2}
				/>
				{fieldErrors.description ? (
					<span className={fieldErrorClass}>{fieldErrors.description}</span>
				) : null}
			</div>
			<div className={fieldGrid}>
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
				{!lockedSource ? (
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
				) : null}
				{!lockedSource ? (
					<Input
						label={t("dashboard.listing.originalAuthorLabel")}
						name="originalAuthor"
						value={form.originalAuthor}
						onChange={setField("originalAuthor")}
						required
						error={fieldErrors.originalAuthor}
					/>
				) : null}
				{!lockedSource ? (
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
				) : null}
			</div>
			<div className={fieldGroupClass}>
				<label htmlFor={purposeId}>{t("dashboard.listing.purposeLabel")}</label>
				<Textarea
					id={purposeId}
					uiSize={editing ? "md" : "sm"}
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
					label={t("dashboard.form.licenseIdLabel")}
					name="licenseId"
					value={form.licenseId}
					onChange={setField("licenseId")}
					required
					error={fieldErrors.licenseId}
					autoComplete="off"
					spellCheck={false}
				/>
			</div>
			{editing ? (
				optionalFields
			) : (
				<details
					open={
						fieldErrors.authorUrl ||
						fieldErrors.presenterUrl ||
						fieldErrors.licenseUrl
							? true
							: undefined
					}
				>
					<summary>{t("catalog.detail.detailsToggle")}</summary>
					{optionalFields}
				</details>
			)}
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
	relation,
	onBack,
}: {
	publisher: PublisherClient;
	onChanged: (record: PackageRecord) => void;
	/** When set, the form edits this listing package instead of creating. */
	pkg?: PackageRecord;
	relation?: "author" | "third-party";
	onBack?: () => void;
}) {
	const { t } = useTranslation("web");
	const editing = pkg !== undefined;
	const [form, setForm] = useState<ListingFormState>(() =>
		pkg
			? formFromPackage(pkg)
			: { ...INITIAL_FORM, relation: relation ?? "author" },
	);
	const [stage, setStage] = useState<"source" | "details" | "preview">(
		"source",
	);
	const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
	const [agree, setAgree] = useState(false);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [lookup, setLookup] = useState<ListingLookupResponse | null>(null);
	const [lookupPending, setLookupPending] = useState(false);
	const [lookupError, setLookupError] = useState<string | null>(null);
	const lookupSequence = useRef(0);
	const submitting = useRef(false);
	const checkedUrl = useRef<string | null>(null);

	const setField =
		(key: FieldKey) =>
		(
			event:
				| React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
				| React.ChangeEvent<HTMLSelectElement>,
		) => {
			const value = event.target.value;
			setFieldErrors((previous) => {
				if (!previous[key] && !previous.form) return previous;
				const next = { ...previous };
				delete next[key];
				delete next.form;
				return next;
			});
			if (
				key === "canonicalUrl" ||
				key === "originalAuthor" ||
				(key === "platforms" && stage === "source")
			) {
				lookupSequence.current += 1;
				setLookup(null);
				setLookupError(null);
				checkedUrl.current = null;
				setLookupPending(false);
			}
			setForm((prev) => ({ ...prev, [key]: value }));
		};

	const validate = (requireConsent = true) =>
		validateListing(
			form,
			editing,
			checkedUrl.current,
			lookup,
			agree,
			requireConsent,
			t,
		);

	/**
	 * Dedupe probe (Issue #1188): asks the publisher whether the canonical
	 * URL already backs another listing. In edit mode the package's own
	 * match is filtered out — it is the entry being revised, not a
	 * conflict.
	 */
	const runLookup = async () => {
		const url = form.canonicalUrl.trim();
		if (
			!httpsUrl(url) ||
			(!editing &&
				(!form.originalAuthor.trim() || splitList(form.platforms).length === 0))
		) {
			setFieldErrors((prev) => ({
				...prev,
				...(!httpsUrl(url)
					? { canonicalUrl: t("dashboard.listing.errors.httpsUrl") }
					: {}),
				...(!form.originalAuthor.trim()
					? { originalAuthor: t("dashboard.form.errors.required") }
					: {}),
				...(splitList(form.platforms).length === 0
					? { platforms: t("dashboard.form.errors.required") }
					: {}),
			}));
			return;
		}
		const sequence = ++lookupSequence.current;
		setLookupPending(true);
		setLookupError(null);
		setLookup(null);
		try {
			const result = await publisher.lookupListing({ url });
			if (sequence !== lookupSequence.current) return;
			setLookup({
				...result,
				matches: editing
					? result.matches.filter((m) => m.packageId !== pkg.packageId)
					: result.matches,
			});
			checkedUrl.current = url;
			if (!editing && result.matches.length === 0) setStage("details");
		} catch (cause) {
			if (sequence !== lookupSequence.current) return;
			setLookupError(describeApiError(t, cause));
		} finally {
			setLookupPending((pending) =>
				sequence === lookupSequence.current ? false : pending,
			);
		}
	};

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!editing && stage !== "preview") return;
		if (submitting.current) return;
		const errors = validate();
		setFieldErrors(errors);
		setSubmitError(null);
		if (Object.keys(errors).length > 0) return;
		submitting.current = true;
		setPending(true);
		try {
			const request = buildCreateRequest(form, pkg);
			const record = editing
				? await publisher.updateListing(pkg.packageId, {
						...request,
						expectedRevision: pkg.revision,
					})
				: await publisher.createListing(request);
			onChanged(record);
			if (!editing) {
				setForm(INITIAL_FORM);
				setAgree(false);
			}
		} catch (cause) {
			setSubmitError(describeApiError(t, cause));
		} finally {
			submitting.current = false;
			setPending(false);
		}
	};

	if (!editing && stage === "source") {
		return (
			<ListingSourceStep
				form={form}
				errors={fieldErrors}
				relation={relation}
				setField={setField}
				lookup={lookup}
				lookupPending={lookupPending}
				lookupError={lookupError}
				runLookup={runLookup}
				onBack={onBack}
			/>
		);
	}

	if (!editing && stage === "preview") {
		return (
			<ListingPreviewStep
				form={form}
				thirdParty={form.relation === "third-party"}
				agree={agree}
				setAgree={setAgree}
				pending={pending}
				onSubmit={handleSubmit}
				onBack={() => {
					setAgree(false);
					setSubmitError(null);
					setStage("details");
				}}
				error={submitError}
				fieldError={fieldErrors.form}
			/>
		);
	}

	return (
		<div
			className={
				!editing
					? css({ maxWidth: "32.5rem", paddingBlock: "2rem 5rem" })
					: undefined
			}
		>
			{!editing ? <ListingDetailsHeading relation={relation} /> : null}
			<Surface variant={editing ? "default" : "raised"} padding="md">
				<form
					className={stack({ gap: 2, align: "stretch" })}
					onSubmit={handleSubmit}
					noValidate={!editing}
					aria-label={t(
						editing
							? "dashboard.listing.editFormLabel"
							: "dashboard.listing.formLabel",
					)}
				>
					{editing ? (
						<>
							<h2 className={s.h3}>{t("dashboard.listing.editTitle")}</h2>
							<p className={s.body}>{t("dashboard.listing.editLead")}</p>
						</>
					) : null}
					{!editing ? (
						<ListingSourceReadback
							canonicalUrl={form.canonicalUrl}
							originalAuthor={form.originalAuthor}
						/>
					) : null}
					<ListingFields
						form={form}
						editing={editing}
						lockedSource={!editing}
						fieldErrors={fieldErrors}
						setField={setField}
						setForm={setForm}
					/>
					{editing && pkg ? (
						<ListingVersionSection
							pkg={pkg}
							publisher={publisher}
							onChanged={onChanged}
						/>
					) : null}
					{editing ? (
						<ListingEditActions
							canLookup={Boolean(httpsUrl(form.canonicalUrl))}
							lookupPending={lookupPending}
							lookupError={lookupError}
							lookup={lookup}
							runLookup={runLookup}
							agree={agree}
							setAgree={setAgree}
							agreeError={fieldErrors.agree}
							pending={pending}
						/>
					) : null}
					<div className={cluster({ gap: 2 })}>
						{editing ? null : (
							<>
								<Button
									type="button"
									variant="primary"
									uiSize="lg"
									onClick={() => {
										const errors = validate(false);
										setFieldErrors(errors);
										if (Object.keys(errors).length === 0) {
											setAgree(false);
											setStage("preview");
										}
									}}
								>
									{t("dashboard.workspace.preview")}
								</Button>
								<Button
									type="button"
									variant="secondary"
									uiSize="lg"
									onClick={() => {
										setAgree(false);
										setSubmitError(null);
										setStage("source");
									}}
								>
									{t("dashboard.workspace.back")}
								</Button>
							</>
						)}
					</div>
					{fieldErrors.form ? (
						<Notice tone="error" role="alert">
							{fieldErrors.form}
						</Notice>
					) : null}
					{submitError ? (
						<Notice tone="error" role="alert">
							{submitError}
						</Notice>
					) : null}
				</form>
			</Surface>
		</div>
	);
}
