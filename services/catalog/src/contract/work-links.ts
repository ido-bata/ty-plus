import { PACKAGE_SEMVER_PATTERN } from "./types";

/**
 * Work links (Issue #1190, spec #1180/#1182): the author-attached SNS
 * surface of a catalog work — one author profile plus announcement
 * (original) posts, associated with the work/version they describe.
 *
 * This module is the single source of truth for the allowlisted URL
 * shapes, the author-consistency rule, and the public projection, so the
 * publisher write path and the catalog read path can never disagree.
 *
 * Supported providers (kept deliberately small — extend only with a
 * documented host/path rule):
 *
 * - `x`      — x.com / twitter.com profile `/<handle>` and original post
 *              `/<handle>/status/<id>`.
 * - `bluesky`— bsky.app profile `/profile/<handle>` and post
 *              `/profile/<handle>/post/<rkey>`.
 * - `github` — github.com profile `/<owner>` only; GitHub has no
 *              "announcement post" shape, so `announcement` links are
 *              rejected for this provider.
 *
 * Author-consistency rule (checkable, no network verification): an
 * announcement's account — the handle embedded in the post URL — must
 * equal the account of the author-profile link for the same provider
 * when such a profile exists in the same link set. Announcements for a
 * provider without a declared profile are still accepted (the package
 * owner attests them), but the public projection re-checks the rule and
 * drops any mismatch defensively. Third-party listings never project
 * links at all — an introducer's SNS is not the author's.
 */

export type WorkLinkProvider = "x" | "bluesky" | "github";
export type WorkLinkKind = "author-profile" | "announcement";

export const WORK_LINK_PROVIDERS: readonly WorkLinkProvider[] = [
	"x",
	"bluesky",
	"github",
];

export const WORK_LINK_KINDS: readonly WorkLinkKind[] = [
	"author-profile",
	"announcement",
];

/** Caps keep the public projection small and the write payload bounded. */
export const MAX_AUTHOR_PROFILES = WORK_LINK_PROVIDERS.length;
export const MAX_ANNOUNCEMENTS = 10;
export const MAX_WORK_LINKS = MAX_AUTHOR_PROFILES + MAX_ANNOUNCEMENTS;

/**
 * A validated link as submitted by the publisher. `account` is derived
 * server-side from the URL — never client-supplied.
 */
export interface WorkLinkInput {
	kind: WorkLinkKind;
	provider: WorkLinkProvider;
	/** Normalized URL: https, no query/fragment, no trailing slash. */
	url: string;
	/** Announcements only: optional SemVer tag of the announced version. */
	version?: string;
}

/** Stored row shape (migration 0006 `work_links`). */
export interface WorkLinkRecord extends WorkLinkInput {
	linkId: string;
	contentId: string;
	/** Owning package for community works; absent for official works. */
	packageId?: string;
	/** Internal subject that declared the link — never public. */
	creatorId: string;
	/** Normalized account handle used by the consistency check. */
	account: string;
	createdAt: string;
	updatedAt: string;
}

/** Public projection carried on a catalog entry (no ids/accounts). */
export interface CatalogWorkLink {
	provider: WorkLinkProvider;
	url: string;
}

export interface CatalogWorkLinks {
	authorProfile?: CatalogWorkLink;
	announcements?: CatalogWorkLink[];
}

const X_HOSTS = new Set([
	"x.com",
	"www.x.com",
	"twitter.com",
	"www.twitter.com",
	"mobile.twitter.com",
]);
const X_HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const X_STATUS_RE = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/;
const X_RESERVED = new Set([
	"home",
	"explore",
	"notifications",
	"messages",
	"i",
	"search",
	"settings",
	"login",
	"logout",
	"signup",
	"compose",
	"intent",
	"share",
	"hashtag",
	"topics",
	"tos",
	"privacy",
	"download",
	"about",
	"jobs",
	"help",
	"support",
]);

const BSKY_HOSTS = new Set(["bsky.app", "www.bsky.app"]);
const BSKY_HANDLE_RE =
	/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const BSKY_PROFILE_RE = /^\/profile\/([A-Za-z0-9.-]{1,253})\/?$/;
const BSKY_POST_RE =
	/^\/profile\/([A-Za-z0-9.-]{1,253})\/post\/([A-Za-z0-9-]{1,128})\/?$/;

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);
const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GITHUB_RESERVED = new Set([
	"about",
	"apps",
	"collections",
	"contact",
	"customer-stories",
	"dashboard",
	"enterprise",
	"events",
	"explore",
	"features",
	"gist",
	"issues",
	"join",
	"login",
	"logout",
	"marketplace",
	"mobile",
	"new",
	"notifications",
	"orgs",
	"organizations",
	"pricing",
	"pulls",
	"readme",
	"search",
	"security",
	"settings",
	"signup",
	"site",
	"sponsors",
	"stars",
	"team",
	"topics",
	"trending",
	"users",
	"watching",
]);

export interface ParsedWorkLinkUrl {
	/** Normalized public URL (origin + path only). */
	url: string;
	/** Lowercased account handle embedded in the URL. */
	account: string;
}

/**
 * Parse and normalize one SNS URL for `provider` + `kind`. Returns `null`
 * for non-HTTPS input, off-allowlist hosts, wrong path shapes, reserved
 * paths, or a kind the provider does not support. The stored `url` keeps
 * the caller's path casing but drops query, fragment and trailing slash.
 */
export function parseWorkLinkUrl(
	provider: WorkLinkProvider,
	kind: WorkLinkKind,
	rawUrl: string,
): ParsedWorkLinkUrl | null {
	let url: URL;
	try {
		url = new URL(rawUrl);
	} catch {
		return null;
	}
	if (url.protocol !== "https:") {
		return null;
	}
	const host = url.hostname.toLowerCase();
	const path = url.pathname.replace(/\/+$/, "") || "/";
	const segments = path.split("/").filter((s) => s.length > 0);

	switch (provider) {
		case "x": {
			if (!X_HOSTS.has(host)) return null;
			if (kind === "author-profile") {
				if (segments.length !== 1) return null;
				const handle = segments[0];
				if (!X_HANDLE_RE.test(handle) || X_RESERVED.has(handle.toLowerCase())) {
					return null;
				}
				return {
					url: `${url.origin}${path}`,
					account: handle.toLowerCase(),
				};
			}
			const match = X_STATUS_RE.exec(path);
			if (!match) return null;
			const handle = match[1];
			if (X_RESERVED.has(handle.toLowerCase())) return null;
			return {
				url: `${url.origin}${path}`,
				account: handle.toLowerCase(),
			};
		}
		case "bluesky": {
			if (!BSKY_HOSTS.has(host)) return null;
			if (kind === "author-profile") {
				const match = BSKY_PROFILE_RE.exec(path);
				if (!match) return null;
				const handle = match[1];
				if (!BSKY_HANDLE_RE.test(handle)) return null;
				return {
					url: `${url.origin}${path}`,
					account: handle.toLowerCase(),
				};
			}
			const match = BSKY_POST_RE.exec(path);
			if (!match) return null;
			const handle = match[1];
			if (!BSKY_HANDLE_RE.test(handle)) return null;
			return {
				url: `${url.origin}${path}`,
				account: handle.toLowerCase(),
			};
		}
		case "github": {
			// GitHub has no announcement-post shape; only profiles.
			if (kind !== "author-profile") return null;
			if (!GITHUB_HOSTS.has(host)) return null;
			if (segments.length !== 1) return null;
			const owner = segments[0];
			if (
				!GITHUB_OWNER_RE.test(owner) ||
				GITHUB_RESERVED.has(owner.toLowerCase())
			) {
				return null;
			}
			return {
				url: `${url.origin}${path}`,
				account: owner.toLowerCase(),
			};
		}
	}
}

/**
 * Infer the provider from a bare URL's host. Used when the write payload
 * omits `provider`; returns `null` for hosts outside the allowlist.
 */
export function inferWorkLinkProvider(rawUrl: string): WorkLinkProvider | null {
	let url: URL;
	try {
		url = new URL(rawUrl);
	} catch {
		return null;
	}
	if (url.protocol !== "https:") {
		return null;
	}
	const host = url.hostname.toLowerCase();
	if (X_HOSTS.has(host)) return "x";
	if (BSKY_HOSTS.has(host)) return "bluesky";
	if (GITHUB_HOSTS.has(host)) return "github";
	return null;
}

export interface NormalizedWorkLink extends WorkLinkInput {
	/** Derived account handle (lowercased). */
	account: string;
}

export type WorkLinkSetResult =
	| { ok: true; value: NormalizedWorkLink[] }
	| { ok: false; message: string };

function isWorkLinkProvider(value: unknown): value is WorkLinkProvider {
	return (
		typeof value === "string" &&
		(WORK_LINK_PROVIDERS as readonly string[]).includes(value)
	);
}

function isWorkLinkKind(value: unknown): value is WorkLinkKind {
	return (
		typeof value === "string" &&
		(WORK_LINK_KINDS as readonly string[]).includes(value)
	);
}

/**
 * Validate a full replacement link set (the PUT body `links` array).
 * Enforces: known kind/provider, allowlisted URL shape per provider+kind,
 * at most one profile per provider, the announcement↔profile account
 * consistency rule, SemVer tags on announcements only, dedupe, and the
 * size caps. `provider` may be omitted — it is inferred from the URL
 * host; a mismatching explicit provider is rejected.
 */
export function validateWorkLinkSet(body: unknown): WorkLinkSetResult {
	if (!Array.isArray(body)) {
		return { ok: false, message: "links must be an array." };
	}
	if (body.length > MAX_WORK_LINKS) {
		return {
			ok: false,
			message: `links must contain at most ${MAX_WORK_LINKS} entries.`,
		};
	}
	const normalized: NormalizedWorkLink[] = [];
	const seen = new Set<string>();
	const profileAccounts = new Map<WorkLinkProvider, string>();
	let profileCount = 0;
	let announcementCount = 0;

	for (const raw of body) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
			return { ok: false, message: "Each link must be an object." };
		}
		const item = raw as Record<string, unknown>;
		for (const key of Object.keys(item)) {
			if (!["kind", "provider", "url", "version"].includes(key)) {
				return { ok: false, message: `Unexpected field "${key}".` };
			}
		}
		if (!isWorkLinkKind(item.kind)) {
			return { ok: false, message: "Invalid link kind." };
		}
		if (typeof item.url !== "string" || item.url.length > 2048) {
			return { ok: false, message: "Invalid link url." };
		}
		const inferred = inferWorkLinkProvider(item.url);
		if (inferred === null) {
			return {
				ok: false,
				message: "url is not on a supported SNS host.",
			};
		}
		let provider: WorkLinkProvider;
		if (item.provider === undefined) {
			provider = inferred;
		} else if (isWorkLinkProvider(item.provider)) {
			if (item.provider !== inferred) {
				return {
					ok: false,
					message: "provider does not match the url host.",
				};
			}
			provider = item.provider;
		} else {
			return { ok: false, message: "Invalid link provider." };
		}
		const parsed = parseWorkLinkUrl(provider, item.kind, item.url);
		if (!parsed) {
			return {
				ok: false,
				message: `url is not a valid ${item.kind} link for ${provider}.`,
			};
		}
		let version: string | undefined;
		if (item.version !== undefined) {
			if (
				item.kind !== "announcement" ||
				typeof item.version !== "string" ||
				item.version.length > 200 ||
				!PACKAGE_SEMVER_PATTERN.test(item.version)
			) {
				return {
					ok: false,
					message: "version is only valid on announcements (SemVer).",
				};
			}
			version = item.version;
		}
		const dedupeKey = `${item.kind}:${provider}:${parsed.url}`;
		if (seen.has(dedupeKey)) {
			return { ok: false, message: "Duplicate link." };
		}
		seen.add(dedupeKey);

		if (item.kind === "author-profile") {
			profileCount += 1;
			if (profileAccounts.has(provider)) {
				return {
					ok: false,
					message: `Only one ${provider} author profile is allowed.`,
				};
			}
			profileAccounts.set(provider, parsed.account);
			normalized.push({
				kind: item.kind,
				provider,
				url: parsed.url,
				account: parsed.account,
			});
		} else {
			announcementCount += 1;
			const profileAccount = profileAccounts.get(provider);
			if (profileAccount !== undefined && profileAccount !== parsed.account) {
				return {
					ok: false,
					message: `Announcement account does not match the ${provider} author profile.`,
				};
			}
			normalized.push({
				kind: item.kind,
				provider,
				url: parsed.url,
				account: parsed.account,
				...(version !== undefined ? { version } : {}),
			});
		}
	}
	if (
		profileCount > MAX_AUTHOR_PROFILES ||
		announcementCount > MAX_ANNOUNCEMENTS
	) {
		return { ok: false, message: "Too many links." };
	}
	return { ok: true, value: normalized };
}

/**
 * Project stored link rows onto a public catalog entry. Hide rules
 * (Issue #1190): third-party listings project nothing (an introducer's
 * SNS is never an author link); announcements tagged with a version show
 * only while that version is current — unversioned announcements always
 * show; an announcement whose account differs from the same-provider
 * author profile is dropped. `currentVersion` is the work's published
 * SemVer for community packages; official works pass `undefined`, so only
 * unversioned announcements project there.
 */
export function projectPublicWorkLinks(
	rows: readonly WorkLinkRecord[],
	opts: { authorRelation: boolean; currentVersion?: string },
): CatalogWorkLinks {
	if (!opts.authorRelation || rows.length === 0) {
		return {};
	}
	const profiles = rows
		.filter((row) => row.kind === "author-profile")
		.sort(
			(a, b) =>
				WORK_LINK_PROVIDERS.indexOf(a.provider) -
				WORK_LINK_PROVIDERS.indexOf(b.provider),
		);
	const profile = profiles[0];
	const profileByProvider = new Map<WorkLinkProvider, string>();
	for (const row of profiles) {
		if (!profileByProvider.has(row.provider)) {
			profileByProvider.set(row.provider, row.account.toLowerCase());
		}
	}
	const announcements = rows
		.filter((row) => {
			if (row.kind !== "announcement") return false;
			if (
				row.version &&
				(opts.currentVersion === undefined ||
					row.version !== opts.currentVersion)
			) {
				return false;
			}
			const expected = profileByProvider.get(row.provider);
			return expected === undefined || expected === row.account.toLowerCase();
		})
		.slice(0, MAX_ANNOUNCEMENTS)
		.map((row) => ({ provider: row.provider, url: row.url }));

	const result: CatalogWorkLinks = {};
	if (profile) {
		result.authorProfile = { provider: profile.provider, url: profile.url };
	}
	if (announcements.length > 0) {
		result.announcements = announcements;
	}
	return result;
}
