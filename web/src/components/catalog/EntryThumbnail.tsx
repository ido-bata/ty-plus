import { cx } from "@ty-plus/ui";
import { FileCode2, Film, LayoutGrid, Puzzle } from "lucide-react";
import { useState } from "react";
import { css } from "@/styled-system/css";
import type { CatalogEntryType } from "../../lib/catalog/types";
import { catalogThumb } from "../../styles/site";

const TYPE_ICON = {
	preset: LayoutGrid,
	script: FileCode2,
	plugin: Puzzle,
	footage: Film,
} as const;

const placeholder = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	color: "text.muted",
});

/**
 * Catalog entry artwork. Renders the published `thumbnailUrl` when the
 * entry provides one; otherwise a neutral per-type glyph in the same
 * frame — never a fabricated screenshot or another work's art.
 */
export function EntryThumbnail({
	type,
	thumbnailUrl,
	alt,
}: {
	type: CatalogEntryType;
	thumbnailUrl?: string;
	alt: string;
}) {
	const [failedUrl, setFailedUrl] = useState<string | null>(null);
	if (thumbnailUrl && thumbnailUrl !== failedUrl) {
		return (
			<img
				className={catalogThumb}
				src={thumbnailUrl}
				alt={alt}
				onError={() => setFailedUrl(thumbnailUrl)}
			/>
		);
	}
	const Icon = TYPE_ICON[type];
	return (
		<div className={cx(catalogThumb, placeholder)} role="img" aria-label={alt}>
			<Icon size={40} aria-hidden />
		</div>
	);
}
