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
	it("reports a moved repository as an upstream failure without following it", async () => {
		const fetchImpl = (async (_url: string, init: RequestInit) => {
			if (init.redirect === "error") throw new TypeError("redirect refused");
			return Response.redirect("https://example.test/moved", 301);
		}) as typeof fetch;
		await expect(
			fetchGitHubRelease({ fetchImpl }, "owner/repo"),
		).rejects.toMatchObject({
			name: "GitHubIngestError",
			status: 502,
		});
	});

	it("authenticates only public release metadata on the fixed GitHub API origin", async () => {
		const calls: Request[] = [];
		const deps: GitHubIngestDeps = {
			app: { clientId: "app", clientSecret: "fixture" },
			fetchImpl: (async (url: string, init: RequestInit) => {
				calls.push(new Request(url, init));
				return Response.json(RELEASE_BODY);
			}) as typeof fetch,
		};
		await fetchGitHubRelease(deps, "owner/repo", "v0.1.0");
		await fetchGitHubRelease(
			{ ...deps, apiBase: "https://example.test" },
			"owner/repo",
		);
		await downloadReleaseAsset(deps, RELEASE_BODY.assets[0]);
		expect(calls[0].url).toBe(
			"https://api.github.com/repos/owner/repo/releases/tags/v0.1.0",
		);
		expect(calls[0].headers.get("authorization")).toBe(
			"Basic " + btoa("app:fixture"),
		);
		expect(calls[0].redirect).toBe("manual");
		expect(calls[1].headers.has("authorization")).toBe(false);
		expect(calls[2].headers.has("authorization")).toBe(false);
	});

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
