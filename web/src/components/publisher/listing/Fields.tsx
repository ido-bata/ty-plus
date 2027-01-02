import type {
	CatalogCompatibility,
	CatalogContentType,
} from "@ty-plus/catalog";
import {
	Checkbox,
	fieldErrorClass,
	fieldGroupClass,
	Input,
	ListSelect,
	Textarea,
} from "@ty-plus/ui";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { stack } from "../../../styles/layout";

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

const fieldGrid = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		sm: "repeat(2, minmax(0, 1fr))",
	},
	gap: "0.75rem",
});

export interface ListingFormState {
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

export type FieldKey = keyof ListingFormState;
export type FieldErrors = Partial<Record<FieldKey | "form" | "agree", string>>;

const HTTPS_URL_RE = /^https:\/\//;

export function splitList(value: string): string[] {
	return value
		.split(",")
		.map((item) => item.trim())
		.filter((item) => item.length > 0);
}

export function httpsUrl(value: string): string | undefined {
	const trimmed = value.trim();
	if (!HTTPS_URL_RE.test(trimmed)) return undefined;
	try {
		const url = new URL(trimmed);
		return url.protocol === "https:" && url.hostname ? trimmed : undefined;
	} catch {
		return undefined;
	}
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

export function ListingFields({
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
