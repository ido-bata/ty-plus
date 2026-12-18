import { describe, expect, it } from "vitest";

import {
	createD1AuthStore,
	type D1DatabaseLike,
	type D1PreparedStatement,
	type D1Result,
} from "./d1-store";

/**
 * Contract test for the D1-backed `AuthStore`. A recording fake verifies
 * that each store operation issues the expected SQL shape (hashed-key
 * lookups, atomic state consumption, live-session join); row-level
 * semantics are covered by the shared in-memory store tests.
 */

interface RecordedCall {
	sql: string;
	values: unknown[];
}

class FakeStatement implements D1PreparedStatement {
	private values: unknown[] = [];
	constructor(
		private readonly db: FakeD1,
		private readonly sql: string,
	) {}
	bind(...values: unknown[]): D1PreparedStatement {
		this.values = values;
		return this;
	}
	async run(): Promise<D1Result> {
		this.db.calls.push({ sql: this.sql, values: this.values });
		return { success: true, results: [] };
	}
	async first<T>(): Promise<T | null> {
		this.db.calls.push({ sql: this.sql, values: this.values });
		return (this.db.queue.shift() ?? null) as T | null;
	}
	async all<T>(): Promise<D1Result<T>> {
		this.db.calls.push({ sql: this.sql, values: this.values });
		return { success: true, results: [] };
	}
}

class FakeD1 implements D1DatabaseLike {
	readonly calls: RecordedCall[] = [];
	readonly queue: unknown[] = [];
	prepare(sql: string): D1PreparedStatement {
		return new FakeStatement(this, sql);
	}
}

const NOW = "2026-01-01T00:00:00.000Z";

describe("createD1AuthStore", () => {
	it("consumes OAuth state with a single atomic DELETE ... RETURNING", async () => {
		const db = new FakeD1();
		db.queue.push({
			return_to: "/dashboard",
			expires_at: "2026-01-01T00:10:00.000Z",
		});
		const store = createD1AuthStore(db);
		const record = await store.consumeOAuthState("statehash", NOW);
		expect(record).toEqual({
			returnTo: "/dashboard",
			expiresAt: "2026-01-01T00:10:00.000Z",
		});
		expect(db.calls).toHaveLength(1);
		expect(db.calls[0].sql).toContain("DELETE FROM auth_oauth_states");
		expect(db.calls[0].sql).toContain("RETURNING");
		expect(db.calls[0].values).toEqual(["statehash", NOW]);
	});

	it("returns null when the state row is absent or expired", async () => {
		const db = new FakeD1();
		const store = createD1AuthStore(db);
		const record = await store.consumeOAuthState("missing", NOW);
		expect(record).toBeNull();
	});

	it("upserts creators keyed by github_user_id and returns a principal", async () => {
		const db = new FakeD1();
		db.queue.push({
			creator_id: "github-42",
			github_user_id: 42,
			handle: "octo",
			role: "admin",
		});
		const store = createD1AuthStore(db);
		const principal = await store.upsertCreator({
			creatorId: "github-42",
			githubUserId: 42,
			handle: "octo",
			role: "admin",
			nowIso: NOW,
		});
		expect(principal).toEqual({
			creatorId: "github-42",
			githubUserId: 42,
			handle: "octo",
			role: "admin",
		});
		expect(db.calls[0].sql).toContain("ON CONFLICT (github_user_id)");
		expect(db.calls[0].values.slice(0, 4)).toEqual([
			"github-42",
			42,
			"octo",
			"admin",
		]);
	});

	it("resolves sessions through a live, unrevoked join on creators", async () => {
		const db = new FakeD1();
		db.queue.push({
			creator_id: "github-42",
			github_user_id: 42,
			handle: "octo",
			role: "creator",
		});
		const store = createD1AuthStore(db);
		const principal = await store.getSessionPrincipal("tokenhash", NOW);
		expect(principal?.creatorId).toBe("github-42");
		expect(principal?.role).toBe("creator");
		expect(db.calls[0].sql).toContain("JOIN auth_creators");
		expect(db.calls[0].sql).toContain("revoked_at IS NULL");
		expect(db.calls[0].sql).toContain("expires_at > ?");
		expect(db.calls[0].values).toEqual(["tokenhash", NOW]);
	});

	it("stores sessions and profiles under hashed keys / creator ids", async () => {
		const db = new FakeD1();
		// RETURNING clauses on the profile upsert/withdraw yield rows.
		const profileRow = {
			creator_id: "github-42",
			display_name: "Octo",
			bio: "hi",
			website: "https://octo.example.com",
			status: "active",
			withdrawn_at: null,
			created_at: NOW,
			updated_at: NOW,
		};
		db.queue.push(profileRow, { ...profileRow, status: "withdrawn" });
		const store = createD1AuthStore(db);
		await store.createSession({
			tokenHash: "hash",
			creatorId: "github-42",
			expiresAt: "2026-02-01T00:00:00.000Z",
			nowIso: NOW,
		});
		expect(db.calls[0].sql).toContain("INSERT INTO auth_sessions");
		expect(db.calls[0].values[0]).toBe("hash");

		const upserted = await store.upsertProfile(
			"github-42",
			{ displayName: "Octo", bio: "hi", website: "https://octo.example.com" },
			NOW,
		);
		expect(upserted.displayName).toBe("Octo");
		expect(db.calls[1].sql).toContain("INSERT INTO auth_profiles");
		expect(db.calls[1].values).toContain("Octo");

		const withdrawn = await store.withdrawProfile("github-42", NOW);
		expect(withdrawn.status).toBe("withdrawn");
		expect(db.calls[2].sql).toContain("status = 'withdrawn'");
	});
});
