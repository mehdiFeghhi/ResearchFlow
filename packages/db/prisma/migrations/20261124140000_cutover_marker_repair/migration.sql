-- P1-T13 — repair the cutover marker left by the pre-T12 defect.
--
-- Before P1-T12, resolveMigrationIssue() set resolvedAt without changing the
-- marker's reason, so a completed marker could still say MIGRATION_IN_PROGRESS.
-- Worse, the T11 rehearsal resolved it while 11 blocking issues remained.
--
-- This is a derived-state repair, not a guess: the marker is reopened when a
-- blocking issue is still unresolved, and completed only when none remains.
-- The historical firstReason is never altered, and the correction is appended
-- to the diagnostic history like any other observation.
--
-- Blocking mirrors runLegacyMigration(): the marker itself is excluded, and a
-- preserved public source that was ALWAYS only a preserved public source does
-- not block migration completion (it remains an enablement blocker).

INSERT INTO "MigrationIssueEvent" ("id", "issueId", "kind", "reason", "detail", "createdAt")
SELECT
  'repair-cutover-marker-p1-t13',
  mi."id",
  CASE WHEN blocking.n > 0 THEN 'REOPENED' ELSE 'RESOLVED' END,
  CASE WHEN blocking.n > 0 THEN 'MIGRATION_INCOMPLETE' ELSE 'MIGRATION_COMPLETE' END,
  CASE
    WHEN blocking.n > 0 THEN 'P1-T13 repair: ' || blocking.n || ' blocking MigrationIssue row(s) remain'
    ELSE 'P1-T13 repair: no blocking MigrationIssue row remains'
  END,
  now()
FROM "MigrationIssue" mi
CROSS JOIN (
  SELECT count(*) AS n
  FROM "MigrationIssue"
  WHERE "id" <> 'cutover-legacy-file-migration'
    AND "resolvedAt" IS NULL
    AND NOT (
      "reason" = 'LEGACY_PUBLIC_KEY'
      AND ("firstReason" IS NULL OR "firstReason" = 'LEGACY_PUBLIC_KEY')
    )
) AS blocking
WHERE mi."id" = 'cutover-legacy-file-migration'
  AND mi."reason" = 'MIGRATION_IN_PROGRESS'
  AND mi."resolvedAt" IS NOT NULL;

UPDATE "MigrationIssue" mi
SET "reason" = CASE WHEN blocking.n > 0 THEN 'MIGRATION_INCOMPLETE' ELSE 'MIGRATION_COMPLETE' END,
    "resolvedAt" = CASE WHEN blocking.n > 0 THEN NULL ELSE mi."resolvedAt" END,
    "resolutionReason" = CASE
      WHEN blocking.n > 0 THEN NULL
      ELSE COALESCE(mi."resolutionReason", 'P1-T13 repair: every required private destination verified')
    END,
    "updatedAt" = now()
FROM (
  SELECT count(*) AS n
  FROM "MigrationIssue"
  WHERE "id" <> 'cutover-legacy-file-migration'
    AND "resolvedAt" IS NULL
    AND NOT (
      "reason" = 'LEGACY_PUBLIC_KEY'
      AND ("firstReason" IS NULL OR "firstReason" = 'LEGACY_PUBLIC_KEY')
    )
) AS blocking
WHERE mi."id" = 'cutover-legacy-file-migration'
  AND mi."reason" = 'MIGRATION_IN_PROGRESS'
  AND mi."resolvedAt" IS NOT NULL;
