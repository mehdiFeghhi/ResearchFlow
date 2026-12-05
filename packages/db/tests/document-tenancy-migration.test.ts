import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * T3-1 static guard for the Workspace-owned document tenancy migration.
 *
 * Behavioural proof runs against a disposable PostgreSQL instance in
 * `document-tenancy.db.test.ts`; this test fails fast if the migration loses a
 * structural tenancy constraint before a database is available.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261130130000_t3_1_document_tenancy/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");
const paperIdentityMigrationPath = resolve(
  here,
  "../prisma/migrations/20261130140000_t3_1_document_version_paper_identity/migration.sql"
);

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

async function paperIdentityMigration(): Promise<string> {
  return readFile(paperIdentityMigrationPath, "utf8");
}

describe("T3-1 document tenancy migration", () => {
  it("creates Document, DocumentVersion and the version-status enum", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TYPE "DocumentVersionStatus" AS ENUM/);
    expect(sql).toMatch(/CREATE TABLE "Document"/);
    expect(sql).toMatch(/CREATE TABLE "DocumentVersion"/);
  });

  it("adds the PaperFile composite unique target", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "PaperFile_ownerWorkspaceId_id_key"\s+ON "PaperFile"\("ownerWorkspaceId", "id"\)/
    );
  });

  it("uses composite tenant foreign keys for Document and DocumentVersion", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "paperId"\) REFERENCES "WorkspacePaper"\("workspaceId", "paperId"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "documentId"\) REFERENCES "Document"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "paperFileId"\) REFERENCES "PaperFile"\("ownerWorkspaceId", "id"\)/
    );
  });

  it("restricts deleting private bytes that a version still references", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /"DocumentVersion_workspaceId_paperFileId_fkey"\s+FOREIGN KEY \("workspaceId", "paperFileId"\)[\s\S]*ON DELETE RESTRICT/
    );
  });

  it("rejects non-positive version numbers", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CONSTRAINT "DocumentVersion_version_positive"\s+CHECK \("version" > 0\)/
    );
  });

  it("is additive and does not assign legacy rows to a Workspace", async () => {
    const sql = await migration();
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bALTER\s+COLUMN\b.*\bTYPE\b/is);
    expect(sql).not.toMatch(/\bUPDATE\s+"PaperFile"/i);
  });

  it("models ownership in Prisma as well as in SQL", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model Document \{[\s\S]*workspaceId String/);
    expect(schema).toMatch(/model DocumentVersion \{[\s\S]*workspaceId String/);
    expect(schema).toMatch(/model PaperFile \{[\s\S]*@@unique\(\[ownerWorkspaceId, id\]\)/);
  });
});

describe("T3-1 follow-up document-version Paper identity migration", () => {
  it("adds a Paper identity column and backfills it from the parent Document", async () => {
    const sql = await paperIdentityMigration();
    expect(sql).toMatch(/ALTER TABLE "DocumentVersion" ADD COLUMN "paperId" TEXT/);
    expect(sql).toMatch(
      /UPDATE "DocumentVersion" AS dv[\s\S]*SET "paperId" = d\."paperId"[\s\S]*FROM "Document" AS d/
    );
    expect(sql).toMatch(/ALTER TABLE "DocumentVersion" ALTER COLUMN "paperId" SET NOT NULL/);
  });

  it("adds composite unique targets carrying the Paper identity", async () => {
    const sql = await paperIdentityMigration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "Document_workspaceId_id_paperId_key"\s+ON "Document"\("workspaceId", "id", "paperId"\)/
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "PaperFile_ownerWorkspaceId_paperId_id_key"\s+ON "PaperFile"\("ownerWorkspaceId", "paperId", "id"\)/
    );
  });

  it("uses composite foreign keys for Workspace and Paper identity", async () => {
    const sql = await paperIdentityMigration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "documentId", "paperId"\)\s+REFERENCES "Document"\("workspaceId", "id", "paperId"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "paperId", "paperFileId"\)\s+REFERENCES "PaperFile"\("ownerWorkspaceId", "paperId", "id"\)/
    );
  });

  it("does not assign or mutate legacy PaperFile ownership", async () => {
    const sql = await paperIdentityMigration();
    expect(sql).not.toMatch(/\bUPDATE\s+"PaperFile"/i);
    expect(sql).not.toMatch(/\bALTER\s+COLUMN\s+"PaperFile"/i);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
  });

  it("models the redundant Paper identity and composite targets in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model Document \{[\s\S]*@@unique\(\[workspaceId, id, paperId\]\)/);
    expect(schema).toMatch(/model DocumentVersion \{[\s\S]*paperId\s+String/);
    expect(schema).toMatch(
      /document\s+Document\s+@relation\((?:"DocumentVersions",\s*)?fields: \[workspaceId, documentId, paperId\], references: \[workspaceId, id, paperId\]/
    );
    expect(schema).toMatch(
      /paperFile\s+PaperFile\s+@relation\(fields: \[workspaceId, paperId, paperFileId\], references: \[ownerWorkspaceId, paperId, id\]/
    );
    expect(schema).toMatch(/model PaperFile \{[\s\S]*@@unique\(\[ownerWorkspaceId, paperId, id\]\)/);
  });
});
