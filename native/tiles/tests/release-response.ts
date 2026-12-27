// Controlled process for the native update input tests. No network or disk I/O.
const [mode, action, version, expected, ...extra] = Bun.argv.slice(2);
const bytes = "fixture delivery";
const sha = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const tag = "v0.16.0";
const name = `ty-plus-${tag}-native-windows-x64.zip`;
const releases = "https://github.com/ido-bata/ty-plus/releases";

if (mode !== "--native-release" || extra.length) process.exit(1);
if (action === "feed" && version === undefined) {
	process.stdout.write(
		JSON.stringify([
			{
				tag_name: tag,
				draft: false,
				prerelease: false,
				html_url: `${releases}/tag/${tag}`,
				published_at: "2026-12-21T00:00:00Z",
				assets: [
					{
						name,
						state: "uploaded",
						browser_download_url: `${releases}/download/${tag}/${name}`,
						digest: `sha256:${sha}`,
					},
				],
			},
		]),
	);
} else if (action === "archive" && `v${version}` === tag && expected === sha) {
	process.stdout.write(bytes);
} else {
	process.exit(1);
}
