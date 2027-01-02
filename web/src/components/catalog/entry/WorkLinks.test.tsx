import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "../../../lib/catalog/types";
import { xPostIntents } from "../../../lib/catalog/work-links";
import { WorkLinks } from "./WorkLinks";

const baseEntry: CatalogEntry = {
	contentId: "work-area",
	revision: 1,
	type: "script",
	title: "Work Area",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [
		{
			name: "fit-selection.jsx",
			size: 2541,
			sha256:
				"00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98",
		},
	],
	publishedAt: "2026-12-13T00:00:00Z",
};

describe("xPostIntents", () => {
	it("derives like/repost intents from an X status URL", () => {
		expect(xPostIntents("https://x.com/author/status/1234567890")).toEqual({
			like: "https://x.com/intent/like?tweet_id=1234567890",
			repost: "https://x.com/intent/retweet?tweet_id=1234567890",
		});
		expect(xPostIntents("https://x.com/author")).toBeNull();
		expect(
			xPostIntents("https://bsky.app/profile/a.bsky.social/post/abc"),
		).toBeNull();
	});
});

describe("WorkLinks", () => {
	it("renders nothing when the entry carries no links", () => {
		expect(renderToString(<WorkLinks entry={baseEntry} />)).toBe("");
	});

	it("renders the author profile and announcements with X intents", () => {
		const html = renderToString(
			<WorkLinks
				entry={{
					...baseEntry,
					authorProfile: {
						provider: "x",
						url: "https://x.com/typlus",
					},
					announcements: [
						{
							provider: "x",
							url: "https://x.com/typlus/status/42",
						},
						{
							provider: "bluesky",
							url: "https://bsky.app/profile/ty-plus.dev/post/abc",
						},
					],
				}}
			/>,
		);
		expect(html).toContain('href="https://x.com/typlus"');
		expect(html).toContain('href="https://x.com/typlus/status/42"');
		expect(html).toContain('href="https://x.com/intent/like?tweet_id=42"');
		expect(html).toContain('href="https://x.com/intent/retweet?tweet_id=42"');
		// Bluesky announcements get no X intents.
		expect(html).toContain(
			'href="https://bsky.app/profile/ty-plus.dev/post/abc"',
		);
		expect(html.match(/intent\//g)).toHaveLength(2);
	});
});
