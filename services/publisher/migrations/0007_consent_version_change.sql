-- Explicit work-version change audit on consent records (Issue #1208).
--
-- `consent_records.version_change_json` stores the audit payload for an
-- explicit work-version operation (`PUT /publisher/v1/packages/{id}/
-- version`): previous and new versions (`null` = unknown), whether the
-- change was an ordinary update or an error correction, and the recorded
-- correction basis. Ordinary publish / listing-revise consents leave the
-- column NULL.
--
-- Apply with the deployment's D1 migration mechanism BEFORE deploying a
-- Worker build that writes this column (see docs/architecture/catalog/
-- deploy.md). Existing rows are unaffected.

ALTER TABLE consent_records ADD COLUMN version_change_json TEXT;
