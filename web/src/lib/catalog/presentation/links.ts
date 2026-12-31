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
