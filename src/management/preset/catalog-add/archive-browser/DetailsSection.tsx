import { Button, Icon, PathField, sectionLabelClass } from "@ty-plus/ui";
import { ChevronDown, FileSearch, ImageOff } from "lucide-react";
import { forwardRef, type JSX, useImperativeHandle, useState } from "react";
import { useTranslation } from "react-i18next";
import { selectFile } from "@/management/ae/cep/bridge/bolt";
import { MarkdownLiveEditor } from "@/management/preset/markdown/compose/LiveEditor";
import { css, cx } from "@/styled-system/css";

export type ArchiveDetailsSectionProps = {
	description: string;
	onDescriptionChange: (next: string) => void;
	descriptionImage: string;
	onDescriptionImageChange: (next: string) => void;
	browseDir: string;
	/**
	 * Whether to wrap description + image in a collapsible accordion.
	 * Defaults to true so add dialogs keep the section compact by default.
	 */
	useAccordion?: boolean;
	/**
	 * Initial open state for the accordion. Ignored when `useAccordion` is false.
	 * The edit dialog passes `true` so the existing description is visible without
	 * having to expand the section.
	 */
	defaultOpen?: boolean;
};

export type ArchiveDetailsSectionHandle = {
	/**
	 * Returns the current description. The MarkdownLiveEditor is fully
	 * controlled, so `props.description` is always the latest typed value
	 * after `onChange` has fired. Use this from save handlers to read the
	 * latest persisted state without holding an imperative ref.
	 */
	getDescription: () => string;
};

const blockClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "1",
});

const previewBoxClass = css({
	marginTop: "2",
	overflow: "hidden",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget",
});

const previewImageClass = css({
	maxHeight: "40",
	width: "full",
	objectFit: "contain",
});

const previewFallbackClass = css({
	display: "flex",
	minHeight: "24",
	alignItems: "center",
	justifyContent: "center",
	color: "text.muted",
});

const containerNoAccordionClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "4",
});

const containerAccordionClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	gap: "0",
	borderRadius: "shell-sm",
});

const accordionTriggerClass = css({
	display: "flex",
	position: "relative",
	width: "full",
	minWidth: "0",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "2",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget",
	paddingInline: "3",
	paddingBlock: "2",
	textAlign: "left",
	fontSize: "shell-text-sm",
	fontWeight: "medium",
	color: "text.primary",
	_hover: { backgroundColor: "interactive.hover" },
});

/**
 * Full-width click target overlaid on the accordion trigger surface. The
 * trigger div owns the chrome (border, hover fill); this bare Button only
 * provides semantics, the shared focus ring and the disabled treatment.
 */
const accordionTriggerOpenClass = css({
	// Issue #766: while expanded the trigger meets the panel's straight
	// side borders — keeping its rounded bottom corners notched the seam.
	borderBottomLeftRadius: 0,
	borderBottomRightRadius: 0,
});

const accordionHitAreaClass = css({
	position: "absolute",
	inset: "0",
	_focusVisible: {
		boxShadow: "var(--color-focus-ring)",
	},
});

const accordionPanelClass = css({
	display: "flex",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	gap: "4",
	borderLeftWidth: "hairline",
	borderRightWidth: "hairline",
	borderBottomWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	// The panel is the bottom-most element of the open accordion, so it
	// owns the bottom rounding the trigger gives up (issue #766).
	borderBottomLeftRadius: "shell-sm",
	borderBottomRightRadius: "shell-sm",
	backgroundColor: "surface.widget",
	paddingInline: "3",
	paddingBlock: "3",
});

const accordionChevronClass = css({
	flexShrink: "0",
	color: "text.muted",
	transitionProperty: "transform",
});

// Issue #753: `transform` takes a CSS transform value, not a Panda utility
// token — `"rotate-180"` compiled to invalid CSS and the chevron never
// rotated. `rotate(180deg)` is the real declaration.
const accordionChevronOpenClass = css({ transform: "rotate(180deg)" });

// Issue #793: matches `MarkdownLiveEditor`'s own 8rem floor — the
// description field no longer reserves ~7 empty lines for one sentence.
const editorMinHeightClass = css({ minHeight: "8rem" });

/**
 * Detailed preset copy + hero image — collapsed into an accordion so add dialogs
 * stay compact, and opened by default in the edit dialog.
 */
export const ArchiveDetailsSection = forwardRef<
	ArchiveDetailsSectionHandle,
	ArchiveDetailsSectionProps
>(function ArchiveDetailsSection(props, ref): JSX.Element {
	const { t } = useTranslation("presets");
	const browseHint = props.browseDir.trim();
	const useAccordion = props.useAccordion ?? true;
	const [isOpen, setIsOpen] = useState(props.defaultOpen ?? false);
	// Tracks the src that failed to load so a broken image collapses the
	// preview into a visible fallback instead of a thin empty frame
	// (jobs6 remnant). Keyed by src so a new path retries automatically.
	const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);

	useImperativeHandle(
		ref,
		() => ({
			getDescription: () => props.description,
		}),
		[props.description],
	);

	const descriptionBlock = (
		<div className={blockClass}>
			<label
				htmlFor="archive-details-description"
				className={sectionLabelClass}
			>
				{t("presetTool.form.description")}
			</label>
			<MarkdownLiveEditor
				id="archive-details-description"
				value={props.description}
				onChange={props.onDescriptionChange}
				placeholder={t("presetTool.form.descriptionPlaceholder")}
				className={editorMinHeightClass}
				aria-label={t("presetTool.form.description")}
				aria-labelledby="archive-details-description"
			/>
		</div>
	);

	const imageBlock = (
		<div className={blockClass}>
			<label
				htmlFor="archive-details-description-image"
				className={sectionLabelClass}
			>
				{t("presetTool.form.descriptionImage")}
			</label>
			<PathField
				value={props.descriptionImage}
				onChange={props.onDescriptionImageChange}
				onBrowse={() =>
					selectFile(browseHint, "Select image", props.onDescriptionImageChange)
				}
				browseAriaLabel={t("presetTool.form.descriptionImageBrowse")}
				browseSlot={<Icon icon={FileSearch} size={16} aria-hidden />}
				placeholder={t("presetTool.form.descriptionImagePlaceholder")}
				uiSize="md"
				aria-labelledby="archive-details-description-image"
			/>
			{props.descriptionImage.trim() ? (
				<div className={previewBoxClass}>
					{failedImageSrc === props.descriptionImage.trim() ? (
						<div
							className={previewFallbackClass}
							data-testid="description-image-fallback"
						>
							<Icon icon={ImageOff} size={20} aria-hidden />
						</div>
					) : (
						<img
							src={props.descriptionImage.trim()}
							alt=""
							loading="lazy"
							className={previewImageClass}
							onError={() => setFailedImageSrc(props.descriptionImage.trim())}
						/>
					)}
				</div>
			) : null}
		</div>
	);

	if (!useAccordion) {
		return (
			<div className={containerNoAccordionClass}>
				{descriptionBlock}
				{imageBlock}
			</div>
		);
	}

	return (
		<div className={containerAccordionClass}>
			<div
				className={cx(
					accordionTriggerClass,
					isOpen ? accordionTriggerOpenClass : "",
				)}
			>
				<span>{t("presetTool.form.details")}</span>
				<Icon
					icon={ChevronDown}
					size={16}
					aria-hidden
					className={cx(
						accordionChevronClass,
						isOpen ? accordionChevronOpenClass : "",
					)}
				/>
				<Button
					variant="bare"
					uiSize="content"
					className={accordionHitAreaClass}
					onClick={() => setIsOpen((open) => !open)}
					aria-expanded={isOpen}
					aria-controls="archive-details-section"
					data-archive-details-trigger
				/>
			</div>
			{isOpen ? (
				<div
					id="archive-details-section"
					className={accordionPanelClass}
					data-archive-details-panel
				>
					{descriptionBlock}
					{imageBlock}
				</div>
			) : null}
		</div>
	);
});
