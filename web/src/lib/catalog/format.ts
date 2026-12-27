/**
 * Display formatting helpers for catalog metadata. Pure functions so they
 * stay unit-testable and safe to call during SSR (no `window` access).
 */

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

/** `1048576` → `"1 MB"` (binary units, one decimal below 10). */
export function formatBytes(size: number): string {
	if (!Number.isFinite(size) || size < 0) return "";
	if (size < 1024) return `${size} B`;
	let value = size;
	let unit = 0;
	while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
		value /= 1024;
		unit += 1;
	}
	const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
	return `${rounded} ${BYTE_UNITS[unit]}`;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Formats an ISO 8601 timestamp for display. `locale` should be the
 * active i18n language; unknown/invalid input falls back to the raw
 * string rather than rendering "Invalid Date".
 */
export function formatPublishedDate(iso: string, locale: string): string {
	const time = Date.parse(iso);
	if (Number.isNaN(time)) return iso;
	let formatter = dateFormatters.get(locale);
	if (!formatter) {
		// UTC keeps SSR/prerender output identical to the client's first
		// render — a local-timezone format can shift the calendar day and
		// break hydration.
		formatter = new Intl.DateTimeFormat(locale, {
			dateStyle: "medium",
			timeZone: "UTC",
		});
		dateFormatters.set(locale, formatter);
	}
	return formatter.format(new Date(time));
}
