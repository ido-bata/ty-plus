import {
	CATALOG_CONTENT_ID_PATTERN,
	type ExternalListing,
	type ListingCreateRequest,
	type ListingLookupResponse,
	PACKAGE_SEMVER_PATTERN,
	type PackageRecord,
} from "@ty-plus/catalog";
import { Button, Notice, Surface } from "@ty-plus/ui";
import type { TFunction } from "i18next";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { describeApiError } from "../../../lib/api/error-message";
import type { PublisherClient } from "../../../lib/api/publisher";
import { cluster, stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { ListingEditActions } from "../workspace/ListingEditActions";
import { ListingPreviewStep } from "../workspace/ListingPreviewStep";
import { ListingSourceStep } from "../workspace/ListingSourceStep";
import {
	ListingDetailsHeading,
	ListingSourceReadback,
} from "../workspace/ListingSourceSummary";
import {
	type FieldErrors,
	type FieldKey,
	ListingFields,
	type ListingFormState,
} from "./Fields";
import { useListingLookup } from "./useLookup";
import { ListingVersionSection } from "./VersionSection";
import { httpsUrl, splitList } from "./values";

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
	const submitting = useRef(false);
	const {
		lookup,
		lookupPending,
		lookupError,
		checkedUrl,
		reset: resetLookup,
		runLookup,
	} = useListingLookup({
		publisher,
		editing,
		pkg,
		form,
		t,
		onLookupResult: (result) => {
			if (!editing && result.matches.length === 0) setStage("details");
		},
		onInvalidSource: (errors) =>
			setFieldErrors((previous) => ({ ...previous, ...errors })),
	});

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
				resetLookup();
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
