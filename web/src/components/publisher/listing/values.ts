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
