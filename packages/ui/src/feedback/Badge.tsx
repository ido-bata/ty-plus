import { cx } from "@ty-plus/ui/util/cx";
import type { HTMLAttributes, ReactElement, ReactNode } from "react";
import { css } from "@/styled-system/css";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "error";

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
	tone?: BadgeTone;
	uiSize?: "sm" | "md";
	children?: ReactNode;
};

const base = css({
	display: "inline-flex",
	alignItems: "center",
	gap: "1.5",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	backgroundColor: "surface.widget",
	fontWeight: "medium",
	lineHeight: "tight",
	userSelect: "none",
});

const sizes: Record<NonNullable<BadgeProps["uiSize"]>, string> = {
	sm: css({
		paddingInline: "2",
		paddingBlock: "0.5",
		borderRadius: "full",
		fontSize: "text-2xs",
		whiteSpace: "nowrap",
	}),
	md: css({
		fontSize: "text-prompt",
		paddingBlock: "1",
		paddingInline: "2",
		borderRadius: "shell-sm",
		justifyContent: "center",
		minWidth: "min(6.5rem, 100%)",
		maxWidth: "100%",
		whiteSpace: "normal",
		overflowWrap: "anywhere",
		textAlign: "center",
	}),
};
const neutralMedium = css({ color: "text.primary" });

const tones: Record<BadgeTone, string> = {
	neutral: css({ color: "text.muted" }),
	accent: css({ color: "text.accent" }),
	success: css({ color: "status.success" }),
	warning: css({ color: "status.warning" }),
	error: css({ color: "status.error" }),
};

/** Small status/metadata label. Appearance is owned here; do not restyle. */
export function Badge(props: BadgeProps): ReactElement {
	const { className, tone = "neutral", uiSize = "sm", ...rest } = props;
	const color =
		tone === "neutral" && uiSize === "md" ? neutralMedium : tones[tone];
	return (
		<span className={cx(base, sizes[uiSize], color, className)} {...rest} />
	);
}
