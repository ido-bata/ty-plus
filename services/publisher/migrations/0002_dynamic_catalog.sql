-- Dynamic catalog schema (ADR-0009, Issue #1004).
--
-- Single D1 database shared by the publisher write path and the catalog
-- read projection; the auth plane lives in `0001_auth.sql` (`auth_*`
-- tables). `packages` is the source of truth for the publish state
-- machine (draft -> published -> revoked); the `/catalog/v1` read
-- surface derives published entries from rows with status='published',
-- so revocation is expressed by the status flip alone and unknown /
-- draft / revoked contentIds are indistinguishable (404 contract).
-- `creator_id` / `reporter_id` reference `auth_creators.creator_id`
-- values (`github-<id>`) without a declared FK so repositories stay
-- usable against partial test schemas.
--
-- Apply with the deployment's D1 migration mechanism before enabling the
-- publisher Worker bindings.

CREATE TABLE IF NOT EXISTS packages (
	package_id TEXT PRIMARY KEY,
	content_id TEXT NOT NULL,
	creator_id TEXT NOT NULL,
	version TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'revoked')),
	title TEXT NOT NULL,
	type TEXT NOT NULL,
	-- Validated ty-plus.manifest.json captured at archive ingest. NULL
	-- until an archive has been accepted.
	manifest_json TEXT,
	archive_sha256 TEXT,
	archive_size_bytes INTEGER,
	-- Asset object key of the immutable published archive, e.g.
	-- assets/<contentId>/r<revision>/<fileName>. Set at publish time.
	asset_key TEXT,
	asset_file_name TEXT,
	source_kind TEXT CHECK (source_kind IN ('zip-upload', 'github-release')),
	source_repo TEXT,
	source_tag TEXT,
	revision INTEGER,
	-- Version that was live at the last successful publish. Kept separate
	-- from `version` (the staged candidate) so the SemVer monotonicity
	-- check survives archive re-ingest on update.
	published_version TEXT,
	author_name TEXT,
	published_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_packages_creator ON packages (creator_id, created_at);
CREATE INDEX IF NOT EXISTS idx_packages_content ON packages (content_id);
CREATE INDEX IF NOT EXISTS idx_packages_status ON packages (status);
CREATE INDEX IF NOT EXISTS idx_packages_source_repo ON packages (source_repo);

CREATE TABLE IF NOT EXISTS reports (
	report_id TEXT PRIMARY KEY,
	content_id TEXT NOT NULL,
	reporter_id TEXT NOT NULL,
	reason TEXT NOT NULL CHECK (reason IN ('spam', 'illegal', 'malware', 'impersonation', 'other')),
	detail TEXT,
	status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_content ON reports (content_id);
