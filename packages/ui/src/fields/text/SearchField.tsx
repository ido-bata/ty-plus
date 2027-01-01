import { Input } from "@ty-plus/ui/fields/text/Input";
import { Icon } from "@ty-plus/ui/Icon";
import { cx } from "@ty-plus/ui/util/cx";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import type {
	ChangeEvent,
	InputHTMLAttributes,
	JSX,
	ReactNode,
	Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";

export type SearchFieldProps = {
	icon: LucideIcon;
	/**
	 * Control height in spacing units, matching the shared control scale.
	 * Callers must not override the height with `className` — the field's
	 * height is part of its contract.
	 */
	uiSize?: "sm" | "md" | "lg" | "xl";
	/**
	 * When true, the inner input is uncontrolled (no `value` passed through to DOM).
	 * Use with `defaultValue` when a parent listens on bubble (e.g. `data-ws-action` + container `input`).
	 */
	uncontrolled?: boolean;
	className?: string;
	inputClassName?: string;
	/** Optional ref to the inner `<input>` (e.g. imperative clear + `input` dispatch). */
	inputRef?: Ref<HTMLInputElement | null>;
	/**
	 * When true, reserves space between the input and clear button for `inlineTrailing`
	 * (e.g. result count or loading state inside the field).
	 */
	showInlineTrailing?: boolean;
	/** Shown inside the field to the left of the clear button when `showInlineTrailing` is true. */
	inlineTrailing?: ReactNode;
	inlineTrailingClassName?: string;
	/** When set, clear is only shown while the input has text; clearing uses `onClear` or fires an empty `onChange`. */
	showClearButton?: boolean;
	onClear?: () => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

const root = css({
	display: "flex",
	width: "full",
	minWidth: 0,
	maxWidth: "full",
	flex: 1,
	alignItems: "center",
	gap: "1",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.control",
	backgroundColor: "surface.widget",
	paddingInline: "1.5",
	paddingBlock: "0.5",
	transitionProperty: "border-color,box-shadow",
	_focusWithin: {
		borderColor: "interactive.focus",
		boxShadow: "var(--color-focus-ring)",
	},
	// Issue #768: disabled drops the wrapper to the passive `border.subtle`
	// tier. The attribute selector outranks the resting `border.control`
	// utility regardless of atomic-class ordering.
	"&[data-disabled='true']": {
		borderColor: "border.subtle",
	},
});

const iconSlot = css({ flexShrink: 0, color: "text.muted" });

/*
 * Issue #768: the inner `<input>` already dims itself via Input's
 * `_disabled` rule, but the wrapper border, background and leading icon
 * used to stay at full resting strength — a disabled SearchField read as
 * enabled at a glance. The wrapper drops to the passive `border.subtle`
 * tier and the icon dims to match; the input keeps its own 0.5 dim.
 */
const iconDisabled = css({ opacity: 0.5 });

const sizeMap: Record<NonNullable<SearchFieldProps["uiSize"]>, string> = {
	sm: css({ height: "7", minHeight: "7", paddingBlock: 0 }),
	md: css({ height: "8", minHeight: "8", paddingBlock: 0 }),
	lg: css({ height: "9", minHeight: "9", paddingBlock: 0 }),
	xl: css({ height: "12", minHeight: "12", paddingBlock: 0 }),
};

const innerInput = css({
	minWidth: 0,
	width: "full",
	flex: 1,
	border: 0,
	borderWidth: "0",
	borderColor: "transparent",
	backgroundColor: "transparent",
	boxShadow: "none",
	// Issue #144: the inner input must never paint its own focus border —
	// the wrapper's `_focusWithin` ring is the single focus indicator.
	_focus: { borderColor: "transparent" },
	// The wrapper owns the focus indicator (its `_focusWithin` ring). The
	// inner input must not paint a second one.
	_focusVisible: {
		borderColor: "transparent",
		boxShadow: "none",
	},
});

const inlineTrailingCls = css({
	pointerEvents: "none",
	display: "flex",
	minWidth: 0,
	maxWidth: "min(14rem, 42%)",
	flexShrink: 0,
	userSelect: "none",
	alignItems: "center",
	justifyContent: "flex-end",
	gap: "1",
	truncate: true,
	fontSize: "text-xs",
	color: "text.muted",
});

// jobs6 (#792): a 12px icon with 2px padding gave a ~16px hit target —
// well under the ~24px comfortable minimum. Bump the padding to get a
// 24px target and pull the extra footprint back with a matching negative
// margin so the field's layout width is unchanged.
const clearButton = css({
	display: "inline-flex",
	flexShrink: 0,
	alignItems: "center",
	justifyContent: "center",
	borderRadius: "shell-sm",
	padding: "1.5",
	margin: "-1",
	color: "text.muted",
	outline: "none",
	transitionProperty: "color, background-color, border-color",
	_hover: {
		backgroundColor: "interactive.hover",
		color: "text.primary",
	},
	_focusVisible: {
		boxShadow: "var(--color-focus-ring)",
		outlineOffset: "0",
	},
});

export function SearchField({
	icon,
	uiSize = "md",
	uncontrolled = false,
	className,
	inputClassName,
	inputRef,
	showInlineTrailing,
	inlineTrailing,
	inlineTrailingClassName,
	showClearButton,
	onClear,
	value,
	onChange,
	disabled = false,
	...rest
}: SearchFieldProps): JSX.Element {
	const { t } = useTranslation();
	const str = uncontrolled
		? typeof rest.defaultValue === "string"
			? rest.defaultValue
			: ""
		: typeof value === "string"
			? value
			: value === null || value === undefined
				? ""
				: String(value);
	// A disabled field must not offer a clear action.
	const showClear = Boolean(showClearButton && str.length > 0 && !disabled);

	const handleClear = (): void => {
		if (onClear) {
			onClear();
			return;
		}
		if (!onChange) {
			return;
		}
		const synthetic = {
			currentTarget: { value: "" },
			target: { value: "" },
		} as ChangeEvent<HTMLInputElement>;
		onChange(synthetic);
	};

	return (
		<div
			data-disabled={disabled ? "true" : undefined}
			className={cx(root, sizeMap[uiSize], className)}
		>
			<Icon
				icon={icon}
				size={uiSize === "xl" ? 18 : uiSize === "lg" ? 16 : 12}
				className={cx(iconSlot, disabled ? iconDisabled : "")}
				aria-hidden
			/>
			<Input
				ref={inputRef}
				type="search"
				uiSize={uiSize === "xl" || uiSize === "lg" ? "lg" : undefined}
				disabled={disabled}
				{...(uncontrolled
					? { defaultValue: rest.defaultValue, onChange }
					: { value, onChange })}
				className={cx(innerInput, inputClassName)}
				{...(uncontrolled
					? (() => {
							const { defaultValue: _d, ...r } = rest as typeof rest & {
								defaultValue?: unknown;
							};
							return r;
						})()
					: rest)}
			/>
			{showInlineTrailing ? (
				<div className={cx(inlineTrailingCls, inlineTrailingClassName)}>
					{inlineTrailing}
				</div>
			) : null}
			{showClear ? (
				<button
					type="button"
					className={clearButton}
					aria-label={t("ui.searchField.clearAria", {
						defaultValue: "Clear search",
					})}
					title={t("ui.searchField.clearTitle", { defaultValue: "Clear" })}
					onClick={handleClear}
				>
					<Icon icon={X} size={12} aria-hidden />
				</button>
			) : null}
		</div>
	);
}
