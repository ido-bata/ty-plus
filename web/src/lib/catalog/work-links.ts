const X_STATUS_RE =
	/^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/;

/**
 * X web-intent URLs for an original post: like / repost. Derived from the
 * announcement URL's status id — the acquisition-adjacent engagement
 * path (Issue #1190). Returns `null` for non-X or non-status links.
 */
export function xPostIntents(
	url: string,
): { like: string; repost: string } | null {
	const match = X_STATUS_RE.exec(url);
	if (!match) return null;
	const tweetId = match[2];
	return {
		like: `https://x.com/intent/like?tweet_id=${tweetId}`,
		repost: `https://x.com/intent/retweet?tweet_id=${tweetId}`,
	};
}
