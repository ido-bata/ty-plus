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

for (const file of ["0001_auth.sql", "0002_dynamic_catalog.sql"]) {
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
const result = Bun.spawnSync(["npm", ...args], {
	cwd: serviceRoot,
	stdout: "inherit",
	stderr: "inherit",
});
process.exit(result.exitCode ?? 1);
