import { mkdir, mkdtemp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PUBLIC_PAGE_PATHS } from "../src/lib/publicPages";

// The live legacy Worker was built from this revision. Reuse its source,
// lockfile, target name, and Publisher service binding.
const LEGACY_SOURCE = "2c820272013062bb3aa4a8e9766c5ef395b59716";
const overlayPaths = ["src/lib/publicPages.ts", "src/server/legacyRedirect.ts"];
const overlaySha = (await Bun.$`git rev-parse HEAD`.text()).trim();
await Bun.$`git diff --quiet HEAD -- ${[
	"scripts/stageLegacyRedirect.ts",
	...overlayPaths,
].map((path) => `:(top)web/${path}`)}`;
const commonDir =
	await Bun.$`git rev-parse --path-format=absolute --git-common-dir`.text();
const root = (await Bun.$`git rev-parse --show-toplevel`.text()).trim();
const scratch = join(dirname(commonDir.trim()), ".tmp");
await mkdir(scratch, { recursive: true });
const staged = await mkdtemp(join(scratch, "legacy-web-"));
await Bun.$`git -C ${root} archive ${LEGACY_SOURCE} | tar -x -C ${staged}`;

for (const path of overlayPaths) {
	const source = new URL(`../${path}`, import.meta.url);
	await Bun.write(join(staged, "web", path), Bun.file(source));
}

await Bun.write(
	join(staged, "web/public/deploy-info.json"),
	`${JSON.stringify({
		sourceSha: overlaySha,
		target: "production",
		legacySourceSha: LEGACY_SOURCE,
	})}\n`,
);

await Bun.write(
	join(staged, "web/src/legacy-entry.ts"),
	`
import server from "@tanstack/react-start/server-entry";
import { legacyRedirect } from "./server/legacyRedirect";

export default {
	fetch(...args: Parameters<typeof server.fetch>) {
		return legacyRedirect(args[0]) ?? server.fetch(...args);
	},
};
`,
);

const configPath = join(staged, "web/cloudflare.config.ts");
const config = await Bun.file(configPath).text();
const original = 'entrypoint: "@tanstack/react-start/server-entry",';
if (!config.includes(original)) throw new Error("Legacy entrypoint changed");
const workerFirst = PUBLIC_PAGE_PATHS.flatMap((path) =>
	path === "/" ? [path] : [path, `${path}/`],
);
await Bun.write(
	configPath,
	config.replace(
		original,
		`entrypoint: "./src/legacy-entry.ts",\n\tassets: { runWorkerFirst: ${JSON.stringify(workerFirst)} },`,
	),
);
console.log(staged);
