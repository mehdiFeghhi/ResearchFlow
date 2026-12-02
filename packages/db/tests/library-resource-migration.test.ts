import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * L1a-01 static guard for the LibraryResource catalog/reference migration.
 *
 * Behavioural proof runs against a disposable PostgreSQL instance in
 * `library-resource.db.test.ts`. This test fails fast if the migration loses a
 * tenancy, uniqueness, archive, or append-only-history constraint before a
 * database is available.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261130150000_l1a01_library_resource_catalog/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

describe("L1a-01 LibraryResource migration", () => {
  it("creates the three catalog/reference enums", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TYPE "LibraryResourceCategory" AS ENUM/);
    expect(sql).toMatch(/CREATE TYPE "LibraryAccessScope" AS ENUM/);
    expect(sql).toMatch(/CREATE TYPE "LibraryResourceState" AS ENUM/);
  });

  it("creates LibraryResource, LibraryResourceTask and LibraryResourceProject", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TABLE "LibraryResource"/);
    expect(sql).toMatch(/CREATE TABLE "LibraryResourceTask"/);
    expect(sql).toMatch(/CREATE TABLE "LibraryResourceProject"/);
  });

  it("enforces one LibraryResource per Workspace and Paper", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "LibraryResource_workspaceId_paperId_key"\s+ON "LibraryResource"\("workspaceId", "paperId"\)/
    );
  });

  it("enforces PAPER only in L1", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CONSTRAINT "LibraryResource_l1_category_paper"\s+CHECK \("category" = 'PAPER'\)/
    );
  });

  it("keeps archive state and archivedAt consistent", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CONSTRAINT "LibraryResource_archive_consistency"\s+CHECK \(\("state" = 'ARCHIVED'\) = \("archivedAt" IS NOT NULL\)\)/
    );
  });

  it("uses composite Workspace foreign keys for resource and references", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "paperId"\)\s+REFERENCES "WorkspacePaper"\("workspaceId", "paperId"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "resourceId"\)\s+REFERENCES "LibraryResource"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "taskId"\)\s+REFERENCES "ResearchTask"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "projectId"\)\s+REFERENCES "Project"\("workspaceId", "id"\)/
    );
  });

  it("allows only one active reference per pair while preserving history", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "LibraryResourceTask_workspaceId_resourceId_taskId_active_key"[\s\S]*WHERE "removedAt" IS NULL/
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "LibraryResourceProject_ws_resource_project_active_key"[\s\S]*WHERE "removedAt" IS NULL/
    );
    expect(sql).not.toMatch(/CREATE UNIQUE INDEX "LibraryResourceTask_workspaceId_resourceId_taskId_key"/);
    expect(sql).not.toMatch(
      /CREATE UNIQUE INDEX "LibraryResourceProject_workspaceId_resourceId_projectId_key"/
    );
  });

  it("enforces append-only update history at the database boundary", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION "library_resource_task_append_only"/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION "library_resource_project_append_only"/);
    expect(sql).toMatch(/BEFORE UPDATE ON "LibraryResourceTask"/);
    expect(sql).toMatch(/BEFORE UPDATE ON "LibraryResourceProject"/);
    expect(sql).toMatch(/removal timestamp is immutable once set/);
    expect(sql).toMatch(/active rows may only be soft-removed/);
  });

  it("is additive and does not touch existing T3-1/Paper structures", async () => {
    const sql = await migration();
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bALTER\s+COLUMN\b.*\bTYPE\b/is);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+"(Document|DocumentVersion|WorkspacePaper|PaperFile|Paper)"/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\s+"LibraryResource"/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"(Document|DocumentVersion|WorkspacePaper|PaperFile|Paper)"/i);
  });

  it("models the catalog and references in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    const sql = await migration();
    expect(schema).toMatch(/model LibraryResource \{[\s\S]*paperId\s+String/);
    expect(schema).toMatch(/model LibraryResource \{[\s\S]*@@unique\(\[workspaceId, paperId\]\)/);
    expect(schema).toMatch(/model LibraryResource \{[\s\S]*@@unique\(\[workspaceId, id\]\)/);
    expect(schema).toMatch(
      /workspacePaper\s+WorkspacePaper\s+@relation\(fields: \[workspaceId, paperId\], references: \[workspaceId, paperId\]/
    );
    expect(schema).toMatch(
      /model LibraryResourceTask \{[\s\S]*createdByNameSnapshot\s+String[\s\S]*removedByNameSnapshot\s+String\?/
    );
    expect(schema).toMatch(
      /model LibraryResourceProject \{[\s\S]*createdByNameSnapshot\s+String[\s\S]*removedByNameSnapshot\s+String\?/
    );
    expect(schema).not.toMatch(/model LibraryDocument|model LibraryFile/);
    expect(schema).not.toMatch(/model TaskManager|model TaskParticipant/);
    expect(schema).not.toMatch(/model LibraryResourceTopic/);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\s+"LibraryResourceTask"/i);
    expect(sql).not.toMatch(/\bINSERT\s+INTO\s+"LibraryResourceProject"/i);
  });
});
