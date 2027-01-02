import type { D1DatabaseLike as CatalogD1DatabaseLike } from "@ty-plus/catalog/adapters/sql";
import type {
	D1DatabaseLike as AuthD1DatabaseLike,
	D1PreparedStatement as AuthD1PreparedStatement,
} from "../auth/d1/store";

/**
 * Test-only SQLite adapter that satisfies BOTH D1 binding contracts used by
 * the publisher plane:
 *
 * - `auth/d1-store.ts` `D1DatabaseLike` (`prepare`/`bind`/`first`/`all`/`run`)
 * - `@ty-plus/catalog/adapters/sql.ts` `D1DatabaseLike` (same shape plus
 *   `meta.changes` on `run()`)
 *
 * The real Cloudflare `D1Database` binding satisfies both at runtime; this
 * lets worker-entry and integration tests exercise the production SQL
 * (including the real migration files) without a remote database. Never
 * imported by the Worker bundle.
 *
 * Runtime note: vitest runs under Node (`node:sqlite`); repository scripts
 * run under Bun (`bun:sqlite`). Both expose the same
 * `prepare`/`get`/`all`/`run` statement surface, so the adapter picks
 * whichever built-in module the host provides.
 */

type SqliteValue = null | number | bigint | string | Uint8Array;

interface SqliteStatementLike {
	get(...params: SqliteValue[]): unknown;
	all(...params: SqliteValue[]): unknown[];
	run(...params: SqliteValue[]): { changes: number | bigint };
}

interface SqliteDatabaseLike {
	prepare(sql: string): SqliteStatementLike;
	exec(sql: string): void;
}

interface SqliteD1Result<T = Record<string, unknown>> {
	success: boolean;
	results?: T[];
	meta?: { changes?: number };
}

class SqliteD1Statement implements AuthD1PreparedStatement {
	private values: unknown[] = [];

	constructor(
		private readonly statement: SqliteStatementLike,
		readonly sql: string,
	) {}

	bind(...values: unknown[]): this {
		this.values = values;
		return this;
	}

	private params(): SqliteValue[] {
		return this.values as SqliteValue[];
	}

	async first<T = Record<string, unknown>>(): Promise<T | null> {
		const row = this.statement.get(...this.params()) as T | null | undefined;
		return row ?? null;
	}

	async all<T = Record<string, unknown>>(): Promise<SqliteD1Result<T>> {
		const rows = this.statement.all(...this.params()) as T[];
		return { success: true, results: rows };
	}

	async run(): Promise<SqliteD1Result> {
		const info = this.statement.run(...this.params());
		return {
			success: true,
			results: [],
			meta: { changes: Number(info.changes) },
		};
	}
}

export class SqliteD1Database
	implements AuthD1DatabaseLike, CatalogD1DatabaseLike
{
	constructor(private readonly db: SqliteDatabaseLike) {}

	prepare(query: string): SqliteD1Statement {
		return new SqliteD1Statement(this.db.prepare(query), query);
	}

	/**
	 * D1 `batch` equivalent for the catalog executor port: one
	 * transaction, all-or-nothing (Issue #1210).
	 */
	async batch(statements: SqliteD1Statement[]): Promise<SqliteD1Result[]> {
		this.db.exec("BEGIN IMMEDIATE");
		try {
			// Sequential by construction: each statement settles before the
			// next starts, preserving D1 batch order inside the transaction.
			const results = await statements.reduce<Promise<SqliteD1Result[]>>(
				(chain, statement) =>
					chain.then(async (acc) => {
						acc.push(await statement.run());
						return acc;
					}),
				Promise.resolve([]),
			);
			this.db.exec("COMMIT");
			return results;
		} catch (error) {
			this.db.exec("ROLLBACK");
			throw error;
		}
	}
}

async function openSqlite(): Promise<SqliteDatabaseLike> {
	try {
		const mod = (await import("node:sqlite")) as {
			DatabaseSync: new (path: string) => SqliteDatabaseLike;
		};
		return new mod.DatabaseSync(":memory:");
	} catch {
		// Non-literal specifier: `bun:sqlite` has no type declarations under the
		// Node-typed tsconfig, and this branch only runs on the Bun host.
		const specifier = "bun:sqlite";
		const mod = (await import(specifier)) as {
			Database: new (path: string) => SqliteDatabaseLike;
		};
		return new mod.Database(":memory:");
	}
}

/**
 * Open an in-memory D1-shaped database with the given migration SQL applied
 * in order. Pass every production migration file the environment needs
 * (publisher: `0001_auth.sql` then `0002_dynamic_catalog.sql` then
 * `0003_publish_concurrency.sql` then `0004_provider_identities.sql`
 * then `0005_listings.sql` then `0006_work_links.sql` then
 * `0007_consent_version_change.sql`).
 */
export async function createSqliteD1Database(migrationSql: string[]): Promise<{
	db: SqliteDatabaseLike;
	database: SqliteD1Database;
}> {
	const db = await openSqlite();
	for (const sql of migrationSql) {
		db.exec(sql);
	}
	return { db, database: new SqliteD1Database(db) };
}
