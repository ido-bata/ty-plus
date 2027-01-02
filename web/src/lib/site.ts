// vite.config.ts defines VITE_TY_PLUS_SITE_ORIGIN from deployment.json for
// every Vite build; the literal fallback only covers non-Vite runners
// (vitest). Keep it in sync with web/deployment.json production.origin —
// `vite dev` cannot import the registry JSON inside the workerd runner.
const FALLBACK_SITE_ORIGIN = "https://ty-plus-web.ty-plus-catalog.workers.dev";

/** Canonical external destinations for the official site. */
export const SITE = {
	name: "ty-plus",
	url: import.meta.env?.VITE_TY_PLUS_SITE_ORIGIN || FALLBACK_SITE_ORIGIN,
	repo: "https://github.com/ido-bata/ty-plus",
	releases: "https://github.com/ido-bata/ty-plus/releases",
	latestRelease: "https://github.com/ido-bata/ty-plus/releases/latest",
	issues: "https://github.com/ido-bata/ty-plus/issues",
	newIssue: "https://github.com/ido-bata/ty-plus/issues/new/choose",
	security: "https://github.com/ido-bata/ty-plus/blob/main/SECURITY.md",
	userGuide:
		"https://github.com/ido-bata/ty-plus/blob/main/docs/user-guide/index.md",
	installation:
		"https://github.com/ido-bata/ty-plus/blob/main/docs/user-guide/installation.md",
	license: "https://github.com/ido-bata/ty-plus/blob/main/LICENSE",
	contributing: "https://github.com/ido-bata/ty-plus/blob/main/CONTRIBUTING.md",
} as const;

export const NAV_LINKS = [
	{ to: "/catalog", labelKey: "chrome:navLinks.tools" },
	{ to: "/docs", labelKey: "chrome:navLinks.docs" },
	{ to: "/support", labelKey: "chrome:navLinks.support" },
	{
		to: "/features",
		labelKey: "chrome:navLinks.features",
		collapsedOnly: true,
	},
	{
		to: "/changelog",
		labelKey: "chrome:navLinks.changelog",
		collapsedOnly: true,
	},
] as const;

export function publicPageUrl(path: string) {
	return new URL(path, SITE.url).href;
}

export function publicPageHead<T>(path: string, meta: T[]) {
	const href = publicPageUrl(path);
	return {
		meta: [...meta, { property: "og:url", content: href }],
		links: [{ rel: "canonical", href }],
	};
}
