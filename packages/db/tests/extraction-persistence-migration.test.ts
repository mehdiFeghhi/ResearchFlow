import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * T3-2 static guard for the extraction-persistence migration and schema.
 *
 * Behaviour is proved against a disposable PostgreSQL instance in
 * `extraction-persistence.db.test.ts`; this test fails fast if the migration
 * loses a tenancy/state-machine guarantee or introduces a forbidden subsystem.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");
const remediationMigrationPath = resolve(
  here,
  "../prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql"
);
const startedAtMigrationPath = resolve(
  here,
  "../prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql"
);

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

async function remediationMigration(): Promise<string> {
  return readFile(remediationMigrationPath, "utf8");
}

async function startedAtMigration(): Promise<string> {
  return readFile(startedAtMigrationPath, "utf8");
}

describe("T3-2 extraction persistence migration", () => {
  it("creates the run/page/block tables and their enums", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TYPE "ExtractionRunStatus" AS ENUM \('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED'\)/);
    expect(sql).toMatch(/CREATE TYPE "BlockKind" AS ENUM/);
    expect(sql).toMatch(/CREATE TABLE "ExtractionRun"/);
    expect(sql).toMatch(/CREATE TABLE "ExtractedPage"/);
    expect(sql).toMatch(/CREATE TABLE "ExtractionBlock"/);
  });

  it("adds only the two T3-2 active pointers", async () => {
    const sql = await migration();
    expect(sql).toMatch(/ALTER TABLE "Document" ADD COLUMN\s+"currentVersionId" TEXT/);
    expect(sql).toMatch(/ALTER TABLE "DocumentVersion" ADD COLUMN\s+"activeExtractionRunId" TEXT/);
    expect(sql).not.toMatch(/activeChunkSetId/);
  });

  it("uses composite tenant foreign keys for every extraction relationship", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "documentVersionId"\) REFERENCES "DocumentVersion"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "extractionRunId"\) REFERENCES "ExtractionRun"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "extractionRunId", "pageId"\) REFERENCES "ExtractedPage"\("workspaceId", "extractionRunId", "id"\)/
    );
  });

  it("pins active pointers to the same Workspace and parent", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "id", "currentVersionId"\) REFERENCES "DocumentVersion"\("workspaceId", "documentId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "id", "activeExtractionRunId"\) REFERENCES "ExtractionRun"\("workspaceId", "documentVersionId", "id"\)/
    );
  });

  it("enforces the state machine and activation eligibility in the database", async () => {
    const sql = await migration();
    expect(sql).toMatch(/ExtractionRun must be created in QUEUED state/);
    expect(sql).toMatch(/Invalid ExtractionRun state transition/);
    expect(sql).toMatch(/activeExtractionRunId must reference a SUCCEEDED run/);
    expect(sql).toMatch(/currentVersionId must reference a READY version/);
    expect(sql).toMatch(/ExtractedPage text, geometry and identity are immutable/);
    expect(sql).toMatch(/ExtractionBlock content and identity are immutable/);
  });

  it("adds domain CHECK constraints", async () => {
    const sql = await migration();
    expect(sql).toMatch(/ExtractedPage_pageNumber_positive/);
    expect(sql).toMatch(/ExtractedPage_rotation_valid/);
    expect(sql).toMatch(/ExtractionBlock_ord_nonnegative/);
    expect(sql).toMatch(/ExtractionBlock_char_range/);
  });

  it("is additive and introduces no second queue or vector subsystem", async () => {
    const sql = await migration();
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bExtractionJob\b/);
    expect(sql).not.toMatch(/\bCREATE\s+EXTENSION\b/i);
    expect(sql).not.toMatch(/\bvector\b/i);
    expect(sql).not.toMatch(/\bQdrant\b/i);
  });

  it("models the extraction entities and nullable active pointers in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model ExtractionRun \{[\s\S]*workspaceId\s+String/);
    expect(schema).toMatch(/model ExtractedPage \{[\s\S]*workspaceId\s+String/);
    expect(schema).toMatch(/model ExtractionBlock \{[\s\S]*workspaceId\s+String/);
    expect(schema).toMatch(/model Document \{[\s\S]*currentVersionId String\?/);
    expect(schema).toMatch(/model DocumentVersion \{[\s\S]*activeExtractionRunId String\?/);
    expect(schema).toMatch(/@@unique\(\[workspaceId, documentVersionId, id\]\)/);
    expect(schema).toMatch(/@@unique\(\[workspaceId, extractionRunId, id\]\)/);
    expect(schema).not.toMatch(/model ExtractionJob\b/);
  });
});

describe("T3-2 extraction remediation migration", () => {
  it("adds the BackgroundTask composite target and same-Workspace FK", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "BackgroundTask_workspaceId_id_key"\s+ON "BackgroundTask"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "backgroundTaskId"\)\s+REFERENCES "BackgroundTask"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(/ON DELETE NO ACTION/);
  });

  it("guards page and block INSERT/UPDATE/DELETE by parent RUNNING status", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE OR DELETE ON "ExtractedPage"/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE OR DELETE ON "ExtractionBlock"/);
    expect(sql).toMatch(/ExtractedPage may only be inserted, updated or deleted while its ExtractionRun is RUNNING/);
    expect(sql).toMatch(/ExtractionBlock may only be inserted, updated or deleted while its ExtractionRun is RUNNING/);
    expect(sql).toMatch(/FOR UPDATE/);
  });

  it("freezes terminal run provenance and forbids FAILED -> RUNNING", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(/ExtractionRun identity and provenance are immutable/);
    expect(sql).toMatch(/ExtractionRun terminal state is immutable/);
    expect(sql).not.toMatch(/OLD\."status" = 'FAILED'\s+AND NEW\."status" = 'RUNNING'/);
  });

  it("requires pages on success and protects current-version READY status", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(/SUCCEEDED ExtractionRun requires at least one ExtractedPage/);
    expect(sql).toMatch(/The current DocumentVersion must remain READY/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE OF "status" ON "DocumentVersion"/);
  });

  it("guards direct completed-run deletion while allowing lifecycle cascades", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(/Completed ExtractionRun cannot be deleted directly/);
    expect(sql).toMatch(/pg_trigger_depth\(\)/);
  });

  it("preflights invalid existing data and is additive", async () => {
    const sql = await remediationMigration();
    expect(sql).toMatch(/cross-Workspace BackgroundTask/);
    expect(sql).toMatch(/SUCCEEDED ExtractionRun has no ExtractedPage/);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\s+"ExtractionRun"/i);
    expect(sql).not.toMatch(/\bExtractionJob\b/);
    expect(sql).not.toMatch(/\bQdrant\b/i);
  });
});

describe("T3-2 startedAt integrity migration", () => {
  it("preflights SUCCEEDED rows without startedAt and inconsistent lifecycle metadata", async () => {
    const sql = await startedAtMigration();
    expect(sql).toMatch(/a SUCCEEDED ExtractionRun has no startedAt/);
    expect(sql).toMatch(/a RUNNING ExtractionRun has inconsistent startedAt\/finishedAt\/error metadata/);
    expect(sql).toMatch(/a QUEUED ExtractionRun has operational metadata/);
    expect(sql).toMatch(/finishedAt earlier than startedAt/);
  });

  it("replaces the run transition guard with write-once startedAt semantics", async () => {
    const sql = await startedAtMigration();
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION "t3_2_enforce_extraction_run_transition"/);
    expect(sql).toMatch(/ExtractionRun\.startedAt is write-once/);
    expect(sql).toMatch(/QUEUED -> RUNNING must initialize startedAt/);
    expect(sql).toMatch(/QUEUED -> FAILED is a pre-execution failure and must keep startedAt NULL/);
    expect(sql).toMatch(/SUCCEEDED ExtractionRun from RUNNING must preserve a non-NULL startedAt/);
    expect(sql).toMatch(/FAILED ExtractionRun from RUNNING must preserve a non-NULL startedAt/);
    expect(sql).toMatch(/ExtractionRun\.finishedAt cannot precede startedAt/);
  });

  it("is additive and does not rewrite timestamps", async () => {
    const sql = await startedAtMigration();
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"ExtractionRun"/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\s+"ExtractionRun"/i);
    expect(sql).not.toMatch(/\bExtractionJob\b/);
    expect(sql).not.toMatch(/\bQdrant\b/i);
  });
});
