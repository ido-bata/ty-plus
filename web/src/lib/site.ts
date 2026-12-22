/** Canonical external destinations for the official site. */
export const SITE = {
	name: "ty-plus",
	// Vite replaces this public build-time value for workers.dev deployments.
	// Local builds retain the future brand domain until hosting is configured.
	url: import.meta.env?.VITE_TY_PLUS_SITE_ORIGIN || "https://ty-plus.app",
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
	{ to: "/features", labelKey: "chrome:navLinks.features" },
	{ to: "/catalog", labelKey: "chrome:navLinks.catalog" },
	{ to: "/download", labelKey: "chrome:navLinks.download" },
	{ to: "/docs", labelKey: "chrome:navLinks.docs" },
	{ to: "/changelog", labelKey: "chrome:navLinks.changelog" },
	{ to: "/support", labelKey: "chrome:navLinks.support" },
] as const;
