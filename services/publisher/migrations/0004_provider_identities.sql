-- Provider-neutral creator identities (ADR-0009 contract 3, Issue #1060).
--
-- `auth_creators` previously keyed accounts to `github_user_id`
-- (INTEGER NOT NULL UNIQUE), which made GitHub the only possible login
-- provider. This migration rebuilds the table around a
-- `(provider, subject)` identity pair so Google sign-in can issue
-- accounts without fabricating a GitHub id:
--
--   auth_creators(
--     creator_id TEXT PRIMARY KEY,          -- stable account id
--     provider   TEXT NOT NULL,             -- 'github' | 'google'
--     subject    TEXT NOT NULL,             -- provider-stable subject
--     ...
--   )
--   UNIQUE INDEX (provider, subject)        -- one account per identity
--
-- Existing rows are preserved verbatim: `creator_id`, `handle`, `role`,
-- timestamps, sessions, profiles, packages and reports all keep working.
-- GitHub subjects are backfilled as the decimal `github_user_id`, so the
-- `github-<id>` creatorId convention and the `githubUserId` wire field
-- are unchanged for existing accounts.
--
-- `auth_profiles` / `auth_sessions` declare foreign keys to
-- `auth_creators(creator_id)`. SQLite resolves those references by table
-- name, so the rebuild renames the parent first (children are rewritten
-- to the legacy name), recreates the children against the new table, and
-- only then drops the legacy table — no FK is ever left pointing at a
-- dropped relation and no `PRAGMA foreign_keys` toggle is required.
--
-- `auth_oauth_states` gains the provider binding plus the OIDC `nonce`
-- hash and PKCE `code_verifier` columns via ADD COLUMN (nullable; old
-- rows keep NULL and are accepted by the GitHub flow only).

ALTER TABLE auth_creators RENAME TO auth_creators_legacy;

CREATE TABLE auth_creators (
	creator_id TEXT PRIMARY KEY,
	provider TEXT NOT NULL CHECK (provider IN ('github', 'google')),
	subject TEXT NOT NULL,
	handle TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('creator', 'admin')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_auth_creators_identity
	ON auth_creators (provider, subject);

INSERT INTO auth_creators
	(creator_id, provider, subject, handle, role, created_at, updated_at)
SELECT creator_id, 'github', CAST(github_user_id AS TEXT), handle, role,
	created_at, updated_at
FROM auth_creators_legacy;

-- Rebuild auth_profiles against the new auth_creators.
CREATE TABLE auth_profiles_next (
	creator_id TEXT PRIMARY KEY REFERENCES auth_creators (creator_id),
	display_name TEXT,
	bio TEXT,
	website TEXT,
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
	withdrawn_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

INSERT INTO auth_profiles_next
	(creator_id, display_name, bio, website, status, withdrawn_at,
	 created_at, updated_at)
SELECT creator_id, display_name, bio, website, status, withdrawn_at,
	created_at, updated_at
FROM auth_profiles;

DROP TABLE auth_profiles;
ALTER TABLE auth_profiles_next RENAME TO auth_profiles;

-- Rebuild auth_sessions against the new auth_creators.
CREATE TABLE auth_sessions_next (
	token_hash TEXT PRIMARY KEY,
	creator_id TEXT NOT NULL REFERENCES auth_creators (creator_id),
	created_at TEXT NOT NULL,
	expires_at TEXT NOT NULL,
	revoked_at TEXT
);

INSERT INTO auth_sessions_next
	(token_hash, creator_id, created_at, expires_at, revoked_at)
SELECT token_hash, creator_id, created_at, expires_at, revoked_at
FROM auth_sessions;

DROP TABLE auth_sessions;
ALTER TABLE auth_sessions_next RENAME TO auth_sessions;

CREATE INDEX idx_auth_sessions_creator_id
	ON auth_sessions (creator_id);
CREATE INDEX idx_auth_sessions_expires_at
	ON auth_sessions (expires_at);

-- Provider binding + OIDC material on the one-time state rows.
ALTER TABLE auth_oauth_states ADD COLUMN provider TEXT;
ALTER TABLE auth_oauth_states ADD COLUMN nonce_hash TEXT;
ALTER TABLE auth_oauth_states ADD COLUMN code_verifier TEXT;

DROP TABLE auth_creators_legacy;
