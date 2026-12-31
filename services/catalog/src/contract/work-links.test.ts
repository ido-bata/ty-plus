import { describe, expect, it } from "vitest";
import {
	parseWorkLinkUrl,
	projectPublicWorkLinks,
	validateWorkLinkSet,
	type WorkLinkRecord,
} from "./work-links";

/**
 * Contract tests for the work-links module (Issue #1190): allowlisted
 * URL shapes per provider/kind, the author-consistency rule, caps, and
 * the public projection's hide rules.
 */

describe("parseWorkLinkUrl", () => {
	it("accepts X profile and status URLs on x.com and twitter.com", () => {
		for (const base of ["https://x.com", "https://twitter.com"]) {
			expect(
				parseWorkLinkUrl("x", "author-profile", `${base}/Some_User`),
			).toEqual({ url: `${base}/Some_User`, account: "some_user" });
			expect(
				parseWorkLinkUrl(
					"x",
					"announcement",
					`${base}/Some_User/status/1234567890`,
				),
			).toEqual({
				url: `${base}/Some_User/status/1234567890`,
				account: "some_user",
			});
		}
	});

	it("rejects off-allowlist hosts, http, reserved paths and bad shapes", () => {
		expect(
			parseWorkLinkUrl("x", "author-profile", "https://example.com/foo"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("x", "author-profile", "http://x.com/foo"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("x", "author-profile", "https://x.com/home"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("x", "author-profile", "https://x.com/a/b"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("x", "announcement", "https://x.com/foo"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("x", "announcement", "https://x.com/foo/status/abc"),
		).toBeNull();
	});

	it("accepts Bluesky profile and post URLs only on bsky.app", () => {
		expect(
			parseWorkLinkUrl(
				"bluesky",
				"author-profile",
				"https://bsky.app/profile/alice.bsky.social",
			),
		).toEqual({
			url: "https://bsky.app/profile/alice.bsky.social",
			account: "alice.bsky.social",
		});
		expect(
			parseWorkLinkUrl(
				"bluesky",
				"announcement",
				"https://bsky.app/profile/alice.bsky.social/post/3jfcabc",
			),
		).not.toBeNull();
		expect(
			parseWorkLinkUrl(
				"bluesky",
				"author-profile",
				"https://bsky.social/profile/alice.bsky.social",
			),
		).toBeNull();
	});

	it("accepts GitHub profiles only — announcements are unsupported", () => {
		expect(
			parseWorkLinkUrl("github", "author-profile", "https://github.com/owner"),
		).toEqual({ url: "https://github.com/owner", account: "owner" });
		expect(
			parseWorkLinkUrl("github", "announcement", "https://github.com/owner"),
		).toBeNull();
		expect(
			parseWorkLinkUrl("github", "author-profile", "https://github.com/a/b"),
		).toBeNull();
	});
});

describe("validateWorkLinkSet", () => {
	it("normalizes URLs, infers provider, and derives accounts", () => {
		const result = validateWorkLinkSet([
			{
				kind: "author-profile",
				url: "https://x.com/Author?utm_source=x#frag",
			},
			{
				kind: "announcement",
				provider: "x",
				url: "https://x.com/author/status/42/",
				version: "1.0.0",
			},
		]);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.value).toHaveLength(2);
		expect(result.value[0]).toMatchObject({
			kind: "author-profile",
			provider: "x",
			url: "https://x.com/Author",
			account: "author",
		});
		expect(result.value[1]).toMatchObject({
			kind: "announcement",
			version: "1.0.0",
			account: "author",
		});
	});

	it("rejects non-arrays, unknown fields, and bad kinds/providers", () => {
		expect(validateWorkLinkSet(null).ok).toBe(false);
		expect(validateWorkLinkSet("x").ok).toBe(false);
		expect(
			validateWorkLinkSet([
				{ kind: "author-profile", url: "https://x.com/a", extra: 1 },
			]).ok,
		).toBe(false);
		expect(
			validateWorkLinkSet([{ kind: "blog", url: "https://x.com/a" }]).ok,
		).toBe(false);
		expect(
			validateWorkLinkSet([
				{ kind: "author-profile", provider: "bluesky", url: "https://x.com/a" },
			]).ok,
		).toBe(false);
	});

	it("enforces one profile per provider and the account consistency rule", () => {
		expect(
			validateWorkLinkSet([
				{ kind: "author-profile", url: "https://x.com/one" },
				{ kind: "author-profile", url: "https://x.com/two" },
			]).ok,
		).toBe(false);
		expect(
			validateWorkLinkSet([
				{ kind: "author-profile", url: "https://x.com/author" },
				{
					kind: "announcement",
					url: "https://x.com/other/status/1",
				},
			]).ok,
		).toBe(false);
		// Announcements without a declared profile for that provider pass.
		expect(
			validateWorkLinkSet([
				{
					kind: "announcement",
					url: "https://bsky.app/profile/a.bsky.social/post/xyz",
				},
			]).ok,
		).toBe(true);
	});

	it("rejects versions on profiles, non-SemVer versions, and duplicates", () => {
		expect(
			validateWorkLinkSet([
				{
					kind: "author-profile",
					url: "https://x.com/a",
					version: "1.0.0",
				},
			]).ok,
		).toBe(false);
		expect(
			validateWorkLinkSet([
				{
					kind: "announcement",
					url: "https://x.com/a/status/1",
					version: "latest",
				},
			]).ok,
		).toBe(false);
		expect(
			validateWorkLinkSet([
				{ kind: "author-profile", url: "https://x.com/a" },
				{ kind: "author-profile", url: "https://x.com/a/" },
			]).ok,
		).toBe(false);
	});
});

describe("projectPublicWorkLinks", () => {
	function row(
		overrides: Partial<WorkLinkRecord> &
			Pick<WorkLinkRecord, "kind" | "provider" | "url" | "account">,
	): WorkLinkRecord {
		return {
			linkId: `wlk-${Math.random().toString(36).slice(2)}`,
			contentId: "c",
			creatorId: "creator",
			createdAt: "2026-01-01T00:00:00Z",
			updatedAt: "2026-01-01T00:00:00Z",
			...overrides,
		};
	}

	it("projects nothing for non-author relations", () => {
		const rows = [
			row({
				kind: "author-profile",
				provider: "x",
				url: "https://x.com/a",
				account: "a",
			}),
		];
		expect(projectPublicWorkLinks(rows, { authorRelation: false })).toEqual({});
		expect(projectPublicWorkLinks([], { authorRelation: true })).toEqual({});
	});

	it("projects the first profile and consistent announcements only", () => {
		const rows = [
			row({
				kind: "author-profile",
				provider: "x",
				url: "https://x.com/Author",
				account: "author",
			}),
			row({
				kind: "announcement",
				provider: "x",
				url: "https://x.com/author/status/1",
				account: "author",
			}),
			row({
				kind: "announcement",
				provider: "x",
				url: "https://x.com/other/status/2",
				account: "other",
			}),
			row({
				kind: "announcement",
				provider: "bluesky",
				url: "https://bsky.app/profile/a.bsky.social/post/x",
				account: "a.bsky.social",
			}),
		];
		const projected = projectPublicWorkLinks(rows, { authorRelation: true });
		expect(projected.authorProfile).toEqual({
			provider: "x",
			url: "https://x.com/Author",
		});
		// The mismatched X announcement is dropped; the Bluesky one (no
		// declared Bluesky profile) stays.
		expect(projected.announcements).toEqual([
			{ provider: "x", url: "https://x.com/author/status/1" },
			{
				provider: "bluesky",
				url: "https://bsky.app/profile/a.bsky.social/post/x",
			},
		]);
	});

	it("gates version-tagged announcements on the current work version", () => {
		const rows = [
			row({
				kind: "announcement",
				provider: "x",
				url: "https://x.com/a/status/1",
				account: "a",
				version: "1.0.0",
			}),
			row({
				kind: "announcement",
				provider: "x",
				url: "https://x.com/a/status/2",
				account: "a",
			}),
		];
		const current = projectPublicWorkLinks(rows, {
			authorRelation: true,
			currentVersion: "1.0.0",
		});
		expect(current.announcements).toHaveLength(2);
		const stale = projectPublicWorkLinks(rows, {
			authorRelation: true,
			currentVersion: "2.0.0",
		});
		expect(stale.announcements).toEqual([
			{ provider: "x", url: "https://x.com/a/status/2" },
		]);
		// Official works have no SemVer: versioned announcements hide.
		const official = projectPublicWorkLinks(rows, { authorRelation: true });
		expect(official.announcements).toEqual([
			{ provider: "x", url: "https://x.com/a/status/2" },
		]);
	});
});
