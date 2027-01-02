import { DatabaseSync } from "node:sqlite";
import type {
	SqlBatchOperation,
	SqlExecutor,
	SqlStatement,
	SqlValue,
} from "./sql";

/**
 * `node:sqlite`-backed {@link SqlExecutor} for tests and local
 * development.
 *
 * The dynamic catalog schema is plain SQLite, so the same repositories
 * that run on Cloudflare D1 in production run unmodified against an
 * in-memory database here — including the real migration SQL. (The
 * runtime is Node's `node:sqlite`, which vitest forks provide; Bun also
 * implements the `node:sqlite` surface.)
 */
export function createSqliteExecutor(db: DatabaseSync): SqlExecutor {
	return {
		prepare(sql: string): SqlStatement {
			let params: SqlValue[] = [];
			const statement = db.prepare(sql);
			return {
				bind(...values: SqlValue[]): SqlStatement {
					params = values;
					return this;
				},
				async first<T>(): Promise<T | null> {
					const row = statement.get(...params) as T | undefined;
					return row ?? null;
				},
				async all<T>(): Promise<T[]> {
					return statement.all(...params) as T[];
				},
				async run() {
					const info = statement.run(...params);
					return { changes: Number(info.changes) };
				},
			};
		},
		async batch(operations: readonly SqlBatchOperation[]) {
			// Mirrors D1 `batch`: one transaction, all-or-nothing.
			db.exec("BEGIN IMMEDIATE");
			try {
				const results = operations.map((operation) => ({
					changes: Number(
						db.prepare(operation.sql).run(...operation.values).changes,
					),
				}));
				db.exec("COMMIT");
				return results;
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
		},
	};
}

/** Open an in-memory SQLite database with the catalog migration applied. */
export function createInMemoryCatalogDb(migrationSql: string): {
	db: DatabaseSync;
	executor: SqlExecutor;
} {
	const db = new DatabaseSync(":memory:");
	db.exec(migrationSql);
	return { db, executor: createSqliteExecutor(db) };
}
