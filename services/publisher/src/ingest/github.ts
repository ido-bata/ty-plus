import type { GitHubReleaseWebhook } from "@ty-plus/catalog";
import { ZIP_LIMITS } from "./zip";

/**
 * GitHub Release ingest for the `github-release` package source
 * (ADR-0009 §4). Two entry points share the same validation:
 *
 * - `POST /publisher/v1/packages/{id}/source/github` registers a repo and
 *   immediately performs a manual sync (tag or latest release).
 * - `POST /webhooks/github` reacts to `release` `published`/`released`
 *   events whose `repository.full_name` matches a registered source.
 *
 * SSRF guard: release asset downloads are only allowed from
 * `github.com` (the host `browser_download_url` always uses); redirects
 * are followed by `fetch` but the initial URL is pinned. Sizes are capped
 * at the ZIP compressed limit before the bytes enter the ingest path.
 */

export const GITHUB_API_BASE = "https://api.github.com";
export const GITHUB_ORIGIN = "https://github.com";

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export class GitHubIngestError extends Error {
	constructor(
		message: string,
		readonly status: number,
	) {
		super(message);
		this.name = "GitHubIngestError";
	}
}

export interface GitHubReleaseAsset {
	name: string;
	size: number;
	browser_download_url: string;
}

export interface GitHubReleaseInfo {
	tag_name: string;
	assets: GitHubReleaseAsset[];
}

export interface GitHubIngestDeps {
	fetchImpl: typeof fetch;
	apiBase?: string;
	app?: { clientId: string; clientSecret: string };
	/** Test hook: restrict asset download hosts (defaults to github.com). */
	allowedAssetHosts?: string[];
	maxAssetBytes?: number;
}

export function isValidRepoSlug(repo: string): boolean {
	return REPO_PATTERN.test(repo);
}

function githubHeaders(app?: GitHubIngestDeps["app"]): Record<string, string> {
	return {
		accept: "application/vnd.github+json",
		"user-agent": "ty-plus-publisher",
		"x-github-api-version": "2022-11-28",
		...(app
			? {
					authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}`,
				}
			: {}),
	};
}

async function githubApiGet(
	deps: GitHubIngestDeps,
	path: string,
): Promise<unknown> {
	const base = deps.apiBase ?? GITHUB_API_BASE;
	// Bare call, never `deps.fetchImpl(...)`: workerd's fetch rejects a
	// foreign `this` with "Illegal invocation" (Issue #1045).
	const fetchImpl = deps.fetchImpl;
	const response = await fetchImpl(`${base}${path}`, {
		// Use the OAuth app quota only for public metadata. Neither custom
		// origins nor release-asset redirects may receive this credential.
		headers: githubHeaders(base === GITHUB_API_BASE ? deps.app : undefined),
		redirect: "manual",
	});
	if (response.status === 404) {
		return null;
	}
	if (!response.ok) {
		throw new GitHubIngestError(
			`GitHub API request failed: HTTP ${response.status}`,
			502,
		);
	}
	return response.json();
}

/** Fetch a release by tag, or the repository's latest release. */
export async function fetchGitHubRelease(
	deps: GitHubIngestDeps,
	repo: string,
	tag?: string,
): Promise<GitHubReleaseInfo | null> {
	if (!isValidRepoSlug(repo)) {
		throw new GitHubIngestError("Invalid repository slug.", 400);
	}
	const path = tag
		? `/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`
		: `/repos/${repo}/releases/latest`;
	const data = (await githubApiGet(deps, path)) as {
		tag_name?: string;
		assets?: GitHubReleaseAsset[];
	} | null;
	if (!data || typeof data.tag_name !== "string") {
		return null;
	}
	return {
		tag_name: data.tag_name,
		assets: Array.isArray(data.assets) ? data.assets : [],
	};
}

/**
 * Asset selection rule (ADR-0009 未確定事項): the first asset whose name
 * ends in `.zip` (case-insensitive), in GitHub's listed order. Releases
 * without a ZIP asset are not ingestible.
 */
export function selectZipAsset(
	release: GitHubReleaseInfo,
): GitHubReleaseAsset | null {
	return release.assets.find((asset) => /\.zip$/i.test(asset.name)) ?? null;
}

/**
 * Download a release asset with the SSRF guard and size cap. Only
 * `https://github.com/...` URLs are accepted; anything else is rejected
 * before a single byte is fetched.
 */
export async function downloadReleaseAsset(
	deps: GitHubIngestDeps,
	asset: GitHubReleaseAsset,
): Promise<Uint8Array> {
	const allowedHosts = deps.allowedAssetHosts ?? ["github.com"];
	let url: URL;
	try {
		url = new URL(asset.browser_download_url);
	} catch {
		throw new GitHubIngestError("Asset URL is not a valid URL.", 400);
	}
	if (url.protocol !== "https:" || !allowedHosts.includes(url.hostname)) {
		throw new GitHubIngestError(
			"Asset download URL is not an allowed GitHub host.",
			400,
		);
	}
	const maxBytes = deps.maxAssetBytes ?? ZIP_LIMITS.maxCompressedBytes;
	if (asset.size > maxBytes) {
		throw new GitHubIngestError("Release asset exceeds the size limit.", 413);
	}
	// Bare call, never `deps.fetchImpl(...)`: workerd's fetch rejects a
	// foreign `this` with "Illegal invocation" (Issue #1045).
	const fetchImpl = deps.fetchImpl;
	const response = await fetchImpl(url.href, {
		redirect: "follow",
		headers: { "user-agent": "ty-plus-publisher" },
	});
	if (!response.ok) {
		throw new GitHubIngestError(
			`Asset download failed: HTTP ${response.status}`,
			502,
		);
	}
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength > maxBytes) {
		throw new GitHubIngestError("Release asset exceeds the size limit.", 413);
	}
	return bytes;
}

/** Normalize a webhook payload into the fields the sync path needs. */
export function parseReleaseWebhook(
	payload: unknown,
): GitHubReleaseWebhook | null {
	if (typeof payload !== "object" || payload === null) {
		return null;
	}
	const record = payload as Record<string, unknown>;
	const release = record.release as Record<string, unknown> | undefined;
	const repoRecord = record["repository"] as
		| Record<string, unknown>
		| undefined;
	if (
		typeof release !== "object" ||
		release === null ||
		typeof repoRecord !== "object" ||
		repoRecord === null ||
		typeof release.tag_name !== "string" ||
		typeof repoRecord.full_name !== "string"
	) {
		return null;
	}
	const assets = Array.isArray(release.assets) ? release.assets : [];
	return {
		action: typeof record.action === "string" ? record.action : "",
		release: {
			tag_name: release.tag_name,
			assets: assets
				.filter(
					(asset): asset is Record<string, unknown> =>
						typeof asset === "object" && asset !== null,
				)
				.map((asset) => ({
					name: String(asset.name ?? ""),
					size: typeof asset.size === "number" ? asset.size : 0,
					browser_download_url: String(asset.browser_download_url ?? ""),
				})),
		},
		repo: { full_name: repoRecord.full_name },
	};
}
