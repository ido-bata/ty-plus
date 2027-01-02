-- External canonical listings, consent records, disputes (Issue #1188,
-- design #1182).
--
-- 1. `packages.listing_json` — the full listing payload (package fields
--    the `packages` columns do not cover plus the `ExternalListing`
--    body). NULL on archive-sourced packages; a row with a non-NULL
--    value is a listing and projects `files: []` + `listing` into
--    `/catalog/v1` instead of archive files.
-- 2. `packages.canonical_url` — normalized dedupe key for the listing's
--    original distribution URL. Indexed (non-unique: several publishers
--    may legitimately list the same canonical URL; the lookup endpoint
--    reports matches rather than the schema rejecting them).
-- 3. `packages.held` / `hold_reason` — operator hold, a temporary
--    moderation state distinct from the terminal `revoked` status
--    (ADR-0009). Held published rows are excluded from the public
--    catalog projection until restored.
-- 4. `consent_records` — append-only consent snapshot written at every
--    publish / revise: terms version + body reference, timestamp,
--    internal subject, work version, declared category, license basis
--    and display conditions as they stood at that moment.
-- 5. `disputes` — public dispute intake (correction /
--    owner-management / unauthorized-redistribution) with a minimal
--    public receipt number. Moderation transitions are operator-only.
--    `ip_hash` stores a keyed hash of the claimant's client IP for the
--    per-IP daily intake cap — never the raw address.
--
-- Apply with the deployment's D1 migration mechanism BEFORE deploying a
-- Worker build that uses these columns/tables (see docs/architecture/
-- catalog/deploy.md). Existing rows are unaffected: new columns are
-- nullable or defaulted.

ALTER TABLE packages ADD COLUMN listing_json TEXT;
ALTER TABLE packages ADD COLUMN canonical_url TEXT;
ALTER TABLE packages ADD COLUMN held INTEGER NOT NULL DEFAULT 0;
ALTER TABLE packages ADD COLUMN hold_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_packages_canonical_url
	ON packages (canonical_url) WHERE canonical_url IS NOT NULL;

CREATE TABLE IF NOT EXISTS consent_records (
	consent_id TEXT PRIMARY KEY,
	package_id TEXT NOT NULL,
	content_id TEXT NOT NULL,
	creator_id TEXT NOT NULL,
	terms_version TEXT NOT NULL,
	terms_body_ref TEXT NOT NULL,
	consented_at TEXT NOT NULL,
	work_version TEXT,
	revision INTEGER,
	declared_category TEXT,
	license_basis TEXT,
	display_conditions_json TEXT,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_consent_records_package
	ON consent_records (package_id, consented_at);
CREATE INDEX IF NOT EXISTS idx_consent_records_content
	ON consent_records (content_id);

CREATE TABLE IF NOT EXISTS disputes (
	dispute_id TEXT PRIMARY KEY,
	receipt_number TEXT NOT NULL UNIQUE,
	kind TEXT NOT NULL CHECK (kind IN (
		'correction',
		'owner-management',
		'unauthorized-redistribution'
	)),
	content_id TEXT,
	package_id TEXT,
	target_version TEXT,
	target_url TEXT,
	claimant_name TEXT,
	reply_to TEXT NOT NULL,
	evidence TEXT,
	detail TEXT,
	status TEXT NOT NULL DEFAULT 'received' CHECK (status IN (
		'received',
		'in_review',
		'resolved',
		'dismissed'
	)),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	-- Keyed hash of the claimant's client IP for the intake rate limit;
	-- the raw address is never persisted.
	ip_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes (status, created_at);
CREATE INDEX IF NOT EXISTS idx_disputes_content ON disputes (content_id);
CREATE INDEX IF NOT EXISTS idx_disputes_receipt ON disputes (receipt_number);
CREATE INDEX IF NOT EXISTS idx_disputes_ip_created
	ON disputes (ip_hash, created_at);
