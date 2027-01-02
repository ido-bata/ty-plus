/**
 * Minimal async SQL executor abstraction shared by the catalog adapters.
 *
 * The shape intentionally mirrors the Cloudflare D1 binding API
 * (`prepare` / `bind` / `first` / `all` / `run`) so a `D1Database` can be
 * adapted with zero query changes, while tests and local development can
 * substitute `node:sqlite` (see `./sqlite.ts`) or any other engine that
 * speaks positional `?` parameters.
 */

export type SqlValue = string | number | null | Uint8Array;

export interface SqlStatement {
	bind(...values: SqlValue[]): SqlStatement;
	/** First row as an object, or `null` when the result set is empty. */
	first<T = Record<string, unknown>>(): Promise<T | null>;
	/** All rows as objects. */
	all<T = Record<string, unknown>>(): Promise<T[]>;
	/** Execute a write; resolves with the number of changed rows. */
	run(): Promise<{ changes: number }>;
}

/** One statement inside a {@link SqlExecutor.batch} commit. */
export interface SqlBatchOperation {
	sql: string;
	values: SqlValue[];
}

export interface SqlExecutor {
	prepare(sql: string): SqlStatement;
	/**
	 * Atomic multi-statement commit with D1 `batch` semantics: every
	 * operation lands or none does, and per-statement `changes` come
	 * back in order. Optional — commit paths that require atomicity
	 * (e.g. a state flip plus its audit record, Issue #1210) fail closed
	 * when the engine cannot provide it.
	 */
	batch?(
		operations: readonly SqlBatchOperation[],
	): Promise<{ changes: number }[]>;
}

/**
 * Shape of a Cloudflare D1 result envelope. Declared as a superset of the
 * publisher auth store's `D1Result` (`success` + optional `results`) so a
 * single `D1Database` binding satisfies both adapter contracts; `meta`
 * carries `changes` for write statements.
 */
export interface D1ResultLike<T = Record<string, unknown>> {
	success: boolean;
	results?: T[];
	meta?: { changes?: number };
}

/** Structural subset of the Cloudflare `D1Database` binding we rely on. */
export interface D1PreparedStatementLike {
	bind(...values: SqlValue[]): D1PreparedStatementLike;
	first<T = Record<string, unknown>>(): Promise<T | null>;
	all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
	run(): Promise<D1ResultLike>;
}

export interface D1DatabaseLike {
	prepare(query: string): D1PreparedStatementLike;
	/**
	 * D1's atomic batch commit. Optional in the structural type so
	 * minimal test doubles still satisfy the port; {@link d1Executor}
	 * only exposes `batch` when the binding provides it.
	 */
	batch?(statements: D1PreparedStatementLike[]): Promise<D1ResultLike[]>;
}

function wrapD1Statement(stmt: D1PreparedStatementLike): SqlStatement {
	const wrapper: SqlStatement = {
		bind(...values: SqlValue[]): SqlStatement {
			return wrapD1Statement(stmt.bind(...values));
		},
		first: <T>() => stmt.first<T>(),
		all: async <T>() => (await stmt.all<T>()).results ?? [],
		run: async () => ({
			changes: (await stmt.run()).meta?.changes ?? 0,
		}),
	};
	return wrapper;
}

/**
 * Adapt a Cloudflare D1 binding to {@link SqlExecutor}. D1 `all()` wraps
 * rows in `{ results }` and `run()` reports changes under `meta`; this
 * normalizes both to the flat shape the repositories consume.
 */
export function d1Executor(db: D1DatabaseLike): SqlExecutor {
	const executor: SqlExecutor = {
		prepare(sql: string): SqlStatement {
			return wrapD1Statement(db.prepare(sql));
		},
	};
	if (db.batch) {
		const batch = db.batch.bind(db);
		executor.batch = async (operations) => {
			const results = await batch(
				operations.map((operation) =>
					db.prepare(operation.sql).bind(...operation.values),
				),
			);
			return results.map((result) => ({
				changes: result.meta?.changes ?? 0,
			}));
		};
	}
	return executor;
}
