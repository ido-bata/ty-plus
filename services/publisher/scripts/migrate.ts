#!/usr/bin/env bun
/**
 * Apply the publisher D1 migrations (`services/publisher/migrations/*.sql`)
 * to a Cloudflare D1 database via `cf d1 migrations apply`.
 *
 * Usage:
 *
 *   bun run services/publisher/scripts/migrate.ts --database <d1-database-id>
 *   bun run services/publisher/scripts/migrate.ts --database <id> --local
 *   bun run services/publisher/scripts/migrate.ts --database <id> --dry-run
 *
 * The database id may also come from `TY_PLUS_PUBLISHER_D1_DATABASE_ID`.
 * `--local` targets the local workerd D1 simulation (requires the Worker
 * dev environment); default is the remote database and needs
 * `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` in the environment —
 * this script never reads or prints secret values. Resource creation
 * (`cf d1 create`, `cf r2 bucket create`) is an operator step; see
 * docs/architecture/catalog/deploy.md.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const serviceRoot = join(scriptDir, "..");
const repoRoot = join(serviceRoot, "..", "..");
const migrationsDir = join(serviceRoot, "migrations");

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		database: { type: "string" },
		local: { type: "boolean", default: false },
		"dry-run": { type: "boolean", default: false },
	},
	strict: true,
});

const database =
	values.database ?? process.env.TY_PLUS_PUBLISHER_D1_DATABASE_ID;
if (!database) {
	console.error(
		"migrate: missing D1 database id — pass --database <id> or set TY_PLUS_PUBLISHER_D1_DATABASE_ID",
	);
	process.exit(1);
}

for (const file of [
	"0001_auth.sql",
	"0002_dynamic_catalog.sql",
	"0003_publish_concurrency.sql",
	"0004_provider_identities.sql",
]) {
	if (!existsSync(join(migrationsDir, file))) {
		console.error(`migrate: missing migration file ${file}`);
		process.exit(1);
	}
}

const args = [
	"exec",
	"--no",
	"--",
	"cf",
	"d1",
	"migrations",
	"apply",
	database,
	"--dir",
	migrationsDir,
];
if (values.local) args.push("--local");
if (values["dry-run"]) args.push("--dry-run");

console.log(`migrate: cf d1 migrations apply ${database} (${migrationsDir})`);
// Run cf from the repository root: `cf d1` auto-loads
// `cloudflare.config.ts` found in its cwd, and the publisher config's
// plain `deployment.json` import is rejected by Node without an import
// attribute (Issue #1021). The root has no cf config, and `npm exec`
// still resolves the repo-pinned `cf` bin via the root node_modules.
const result = Bun.spawnSync(["npm", ...args], {
	cwd: repoRoot,
	stdout: "inherit",
	stderr: "inherit",
});
process.exit(result.exitCode ?? 1);
