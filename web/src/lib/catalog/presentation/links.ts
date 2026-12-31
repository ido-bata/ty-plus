/**
 * Canonical public paths for catalog entries. The share URL is always the
 * bare work page — search filters, paging and session state never belong
 * in a link handed to someone else (Issue #1183).
 */
function catalogEntryPath(contentId: string): string {
	return `/catalog/${encodeURIComponent(contentId)}`;
}

export function catalogShareUrl(origin: string, contentId: string): string {
	return `${origin.replace(/\/+$/, "")}${catalogEntryPath(contentId)}`;
}

/**
 * Published asset URL for one entry revision — same shape the catalog
 * API uses (`/assets/{id}/r{rev}/{file}`). `assetBase` comes from the
 * server-side catalog origin so figures resolve through the site relay
 * or the publisher origin exactly like usage-doc media.
 */
export function catalogAssetUrl(assetBase: string, fileName: string): string {
	return `${assetBase.replace(/\/+$/, "")}/${encodeURIComponent(fileName)}`;
}
