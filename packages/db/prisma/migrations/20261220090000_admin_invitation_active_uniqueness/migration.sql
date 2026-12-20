-- A workspace/email pair may have at most one non-accepted, non-revoked
-- invitation row at a time. This is the database-level invariant that makes
-- re-invite/resend invalidation safe under concurrent requests.
--
-- Resolve any historical duplicates before creating the partial unique index:
-- keep the newest active invitation (by createdAt, id) and revoke older ones.
WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "workspaceId", "email"
      ORDER BY "createdAt" DESC, "id" DESC
    ) AS rn
  FROM "Invitation"
  WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL
)
UPDATE "Invitation" AS inv
SET "revokedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE inv."id" = ranked."id" AND ranked.rn > 1;

CREATE UNIQUE INDEX "Invitation_workspaceId_email_active_key"
ON "Invitation" ("workspaceId", "email")
WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
