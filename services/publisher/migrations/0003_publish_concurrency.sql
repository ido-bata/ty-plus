-- Publish concurrency hardening (ADR-0009, Issue #1036).
--
-- The 0002 schema trusted the application to serialize publish / revoke:
-- `nextRevision` was SELECT MAX+1, `savePackage` an unconditional UPSERT,
-- and the published-contentId rule lived only in handler pre-checks. Two
-- overlapping requests could allocate the same revision, overwrite each
-- other's row, or let a revoke sweep delete another package's in-flight
-- archive objects. This migration moves the invariants into D1:
--
-- 1. `packages.state_version` — optimistic-concurrency counter bumped by
--    every state write. Commit paths issue conditional UPDATEs guarded on
--    the version read at request start, so a row that moved (revoke,
--    ingest, concurrent publish) can never be overwritten by a stale
--    snapshot.
-- 2. `idx_packages_published_content` — partial UNIQUE index enforcing at
--    most one `status='published'` row per contentId inside the database
--    itself. Concurrent publishes of the same contentId can no longer
--    both commit; the loser gets a constraint violation and cleans up
--    its own operation-scoped objects.
-- 3. `content_sequences` — per-contentId monotonic revision counter.
--    `allocateRevision` atomically increments it, so concurrent publish
--    operations always receive distinct revision keys and can never
--    put/delete each other's archive objects.
-- 4. `package_assets` — ownership registry of every published-asset
--    object key a package operation claimed (committed revisions AND
--    in-flight pending keys). The revoke sweep deletes only keys
--    registered to the revoked packageId (plus its deterministic legacy
--    revision range and staging key), so it can never reach another
--    package's live or in-flight objects.
--
-- Apply with the deployment's D1 migration mechanism BEFORE deploying a
-- Worker build that uses these tables (see docs/architecture/catalog/
-- deploy.md). Existing databases must satisfy the new unique index —
-- verify no contentId currently has two published rows before applying.

ALTER TABLE packages ADD COLUMN state_version INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_packages_published_content
	ON packages (content_id) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS content_sequences (
	content_id TEXT PRIMARY KEY,
	last_revision INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS package_assets (
	-- Deterministic published-asset object key, e.g.
	-- assets/<contentId>/r<revision>/<fileName>. PRIMARY KEY doubles as
	-- the cross-operation collision guard for revision allocation.
	asset_key TEXT PRIMARY KEY,
	package_id TEXT NOT NULL,
	content_id TEXT NOT NULL,
	revision INTEGER NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_package_assets_package
	ON package_assets (package_id);

-- Seed each contentId's sequence from committed history so the allocator
-- stays ahead of every existing revision (revisions are dense per
-- contentId under the 0002 MAX+1 scheme).
INSERT OR IGNORE INTO content_sequences (content_id, last_revision)
SELECT content_id, COALESCE(MAX(revision), 0)
FROM packages
GROUP BY content_id;
