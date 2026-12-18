-- Auth plane D1 schema (ADR-0009 contract 3, Issue #1003).
--
-- Four tables back the /auth/v1 surface:
--   auth_creators      developer accounts derived from GitHub OAuth
--   auth_profiles      editable developer profile + withdrawal state
--   auth_sessions      opaque session tokens (stored as SHA-256 hashes)
--   auth_oauth_states  one-time OAuth state values (stored as SHA-256 hashes)
--
-- Secrets (OAuth client secret, session material) never live in these
-- tables; only hashes and public profile fields are persisted.

CREATE TABLE IF NOT EXISTS auth_creators (
	creator_id TEXT PRIMARY KEY,
	github_user_id INTEGER NOT NULL UNIQUE,
	handle TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('creator', 'admin')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_profiles (
	creator_id TEXT PRIMARY KEY REFERENCES auth_creators (creator_id),
	display_name TEXT,
	bio TEXT,
	website TEXT,
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
	withdrawn_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
	token_hash TEXT PRIMARY KEY,
	creator_id TEXT NOT NULL REFERENCES auth_creators (creator_id),
	created_at TEXT NOT NULL,
	expires_at TEXT NOT NULL,
	revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_creator_id
	ON auth_sessions (creator_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at
	ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_oauth_states (
	state_hash TEXT PRIMARY KEY,
	return_to TEXT NOT NULL,
	expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_oauth_states_expires_at
	ON auth_oauth_states (expires_at);
