-- Author SNS links: profile + announcement posts (Issue #1190, spec
-- #1180 / #1182).
--
-- `work_links` stores the validated, allowlisted SNS URLs a publisher
-- attaches to a work. Rows are scoped two ways:
--
-- - `package_id` set — community works (archive packages and external
--   listings). The public catalog projects links only through the
--   currently published package, so draft / held / revoked packages and
--   superseded package versions never leak links.
-- - `package_id` NULL — official (Git-managed) works, managed by an
--   operator through `PUT /publisher/v1/contents/{contentId}/links`.
--   Those rows key on `content_id` alone.
--
-- `kind` is `author-profile` (one per provider) or `announcement`
-- (original posts). `account` is the normalized handle extracted from
-- the URL at write time — the author-consistency check compares
-- announcement accounts against the same-provider profile account.
-- `work_version` optionally tags an announcement with the SemVer it
-- announces; the public projection hides announcements whose tag does
-- not match the work's current published version.
--
-- `creator_id` is the internal subject that declared the row — audit
-- data only, never projected publicly.
--
-- Apply with the deployment's D1 migration mechanism BEFORE deploying a
-- Worker build that uses this table (see docs/architecture/catalog/
-- deploy.md). Existing rows are unaffected.

CREATE TABLE IF NOT EXISTS work_links (
	link_id TEXT PRIMARY KEY,
	content_id TEXT NOT NULL,
	package_id TEXT,
	creator_id TEXT NOT NULL,
	kind TEXT NOT NULL CHECK (kind IN ('author-profile', 'announcement')),
	provider TEXT NOT NULL CHECK (provider IN ('x', 'bluesky', 'github')),
	url TEXT NOT NULL,
	account TEXT NOT NULL,
	work_version TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_work_links_package
	ON work_links (package_id);
CREATE INDEX IF NOT EXISTS idx_work_links_content
	ON work_links (content_id, package_id);
