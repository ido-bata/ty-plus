import type { JSX } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { FontLoadVia } from "../faces/useCatalog";

export type FontViewerStatusLineProps = {
	loading: boolean;
	familyCount: number;
	filteredFaceCount: number;
	total: number;
	via: FontLoadVia | null;
};

export function FontViewerStatusLine({
	loading,
	familyCount,
	filteredFaceCount,
	total,
	via,
}: FontViewerStatusLineProps): JSX.Element {
	const { t } = useTranslation("widgets");
	return (
		<div
			className={css({
				display: "flex",
				flexShrink: 0,
				flexWrap: "wrap",
				justifyContent: "space-between",
				columnGap: "2",
				rowGap: "0.5",
				borderBottomWidth: "hairline",
				borderBottomStyle: "solid",
				borderColor: "border.default",
				paddingInline: "0.5",
				// Issue #763: when the provenance label wraps to a second
				// row it must not sit flush against the hairline — keep a
				// little air under the wrapped content.
				paddingBottom: "1.5",
				fontSize: "text-xs",
				color: "text.muted",
			})}
		>
			{/* Issue #797: `flex: 1` gives the stats span a 0% flex basis, so
			    the wrap decision no longer depends on the (longer) stats
			    text — the provenance label stays on the same row and the
			    stats truncate with an ellipsis instead of pushing it to a
			    second line. */}
			<span className={css({ minWidth: 0, flex: "1", truncate: true })}>
				{loading
					? t("fontViewer.loading", { defaultValue: "Loading…" })
					: t("fontViewer.statsLine", {
							families: familyCount,
							faces: filteredFaceCount,
							total,
						})}
			</span>
			{via ? (
				<span className={css({ flexShrink: 0 })}>
					{via === "after-effects"
						? t("fontViewer.viaAfterEffects", {
								defaultValue: "After Effects (app.fonts)",
							})
						: via === "queryLocalFonts"
							? t("fontViewer.viaLocalApi", {
									defaultValue: "Local Font Access API",
								})
							: t("fontViewer.viaDocumentFonts", {
									defaultValue: "document.fonts (subset)",
								})}
				</span>
			) : null}
		</div>
	);
}
