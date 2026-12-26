import { NumberField } from "@ty-plus/ui/fields/choice/NumberField";
import { cx } from "@ty-plus/ui/util/cx";
import type { JSX } from "react";
import { css } from "@/styled-system/css";
import { fieldLabelClass } from "../../styles/typography";

export type RangeFieldProps = {
	label?: string;
	value: number;
	onChange: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	/** Appended to the numeric readout (e.g. "%"). */
	unit?: string;
	/**
	 * Height tier of the paired numeric readout. Defaults to `"sm"` — the
	 * compact readout that keeps slider rows dense. Pass `"md"` when the
	 * field sits beside `md` text inputs so sibling control heights match
	 * (issue #768).
	 */
	numberUiSize?: "sm" | "md" | "lg";
	/**
	 * Disables both the slider and the paired numeric readout (issue #795 —
	 * callers need to park controls that have no effect, e.g. an opacity
	 * slider for a fully transparent colour).
	 */
	disabled?: boolean;
	className?: string;
};

const clamp = (value: number, min: number, max: number): number =>
	Math.min(max, Math.max(min, value));

const wrapper = css({ minWidth: 0, width: "full" });
const labelClass = fieldLabelClass;
const row = css({
	display: "flex",
	width: "full",
	minWidth: 0,
	flexWrap: "nowrap",
	alignItems: "center",
	gap: "2",
});
const rowTopGap = css({ marginTop: "1" });

const RANGE_INPUT_CLASS = cx(
	"ty-ui-range",
	css({
		height: "4",
		minWidth: "16",
		flex: 1,
		cursor: "pointer",
		appearance: "none",
		// Issue #736: WebKit paints its own blue rectangle on a focused
		// range input — suppress it and paint the shared focus ring
		// instead, like Input/Textarea do.
		outline: "none",
		borderRadius: "shell-sm",
		backgroundColor: "transparent",
		accentColor: "text.primary",
		_focus: {
			boxShadow: "var(--color-focus-ring)",
		},
		"&::-webkit-slider-runnable-track": {
			height: "1",
			borderRadius: "full",
			backgroundColor: "border.control",
		},
		"&::-webkit-slider-thumb": {
			marginTop: "-1.5",
			height: "4",
			width: "4",
			cursor: "pointer",
			appearance: "none",
			borderRadius: "full",
			borderWidth: "2px",
			borderStyle: "solid",
			borderColor: "border.control",
			backgroundColor: "text.primary",
		},
		_disabled: {
			opacity: 0.5,
			cursor: "not-allowed",
		},
	}),
);

/**
 * Horizontal range slider paired with a numeric input on one row.
 */
export function RangeField({
	label,
	value,
	onChange,
	min = 0,
	max = 100,
	step = 1,
	unit,
	numberUiSize = "sm",
	disabled,
	className,
}: RangeFieldProps): JSX.Element {
	// Issue #679: the label names the control only; the paired NumberField is
	// the single place that shows the value, with `unit` as its suffix.
	const labelText = label || undefined;
	const valueLabel = `${label ?? "Range"} value${unit !== undefined ? ` ${unit}` : ""}`;

	const commit = (next: number): void => {
		if (!Number.isFinite(next)) {
			return;
		}
		onChange(clamp(next, min, max));
	};

	return (
		<div className={cx(wrapper, className)}>
			{labelText ? <div className={labelClass}>{labelText}</div> : null}
			<div className={cx(row, labelText ? rowTopGap : "")}>
				<input
					type="range"
					min={min}
					max={max}
					step={step}
					value={value}
					disabled={disabled}
					onChange={(e) => commit(Number(e.target.value))}
					aria-label={label ?? "Range"}
					aria-valuetext={unit !== undefined ? `${value}${unit}` : undefined}
					className={RANGE_INPUT_CLASS}
				/>
				<NumberField
					min={min}
					max={max}
					step={step}
					value={value}
					onChange={(v) => commit(Number(v))}
					unit={unit}
					disabled={disabled}
					aria-label={valueLabel}
					uiSize={numberUiSize}
					numberSpinners={false}
					className={css({
						// Issue #448: 14 (56px) clipped multi-digit values such as
						// "-2000.5" — the input needs ~7ch plus inline padding.
						// (spacing "18" does not exist in the token scale.)
						width: "20",
						flexShrink: 0,
						flexBasis: "20",
					})}
					inputClassName={css({
						paddingInline: "1.5",
						textAlign: "center",
						fontVariantNumeric: "tabular-nums",
					})}
				/>
			</div>
		</div>
	);
}
