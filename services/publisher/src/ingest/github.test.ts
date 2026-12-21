import { describe, expect, it } from "vitest";
import {
	downloadReleaseAsset,
	fetchGitHubRelease,
	type GitHubIngestDeps,
} from "./github";

/**
 * workerd's global fetch rejects invocation with a foreign `this`
 * ("Illegal invocation", Issue #1045). The ingest helpers must call the
 * injected fetch as a bare function — `deps.fetchImpl(...)` binds `this`
 * to the deps object and only fails inside the real Worker runtime, which
 * unit tests with plain mocks cannot see. This fetch stands in for the
 * runtime check.
 */
const thisCheckedFetch = (
	respond: (url: string) => Response,
): GitHubIngestDeps["fetchImpl"] =>
	function (this: unknown, input: RequestInfo | URL) {
		if (this !== undefined) {
			throw new TypeError(
				"Illegal invocation: function called with incorrect `this` reference.",
			);
		}
		return Promise.resolve(respond(String(input)));
	} as GitHubIngestDeps["fetchImpl"];

const RELEASE_BODY = {
	tag_name: "v0.1.0",
	assets: [
		{
			name: "fixture.zip",
			size: 4,
			browser_download_url:
				"https://github.com/owner/repo/releases/download/v0.1.0/fixture.zip",
		},
	],
};

describe("GitHub ingest fetch invocation", () => {
	it("fetchGitHubRelease calls fetchImpl without a receiver", async () => {
		const deps: GitHubIngestDeps = {
			fetchImpl: thisCheckedFetch(() => Response.json(RELEASE_BODY)),
		};
		const release = await fetchGitHubRelease(deps, "owner/repo", "v0.1.0");
		expect(release?.tag_name).toBe("v0.1.0");
	});

	it("downloadReleaseAsset calls fetchImpl without a receiver", async () => {
		const deps: GitHubIngestDeps = {
			fetchImpl: thisCheckedFetch(
				() => new Response(new Uint8Array([1, 2, 3, 4])),
			),
		};
		const bytes = await downloadReleaseAsset(deps, {
			name: "fixture.zip",
			size: 4,
			browser_download_url:
				"https://github.com/owner/repo/releases/download/v0.1.0/fixture.zip",
		});
		expect([...bytes]).toEqual([1, 2, 3, 4]);
	});
});
