import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261201120000_l1a02_library_resource_archive_consistency/migration.sql"
);

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

describe("L1a-02 archive consistency migration", () => {
  it("allows historical archived rows without an invented timestamp", async () => {
    const sql = await migration();
    expect(sql).toMatch(/DROP CONSTRAINT "LibraryResource_archive_consistency"/);
    expect(sql).toMatch(
      /ADD CONSTRAINT "LibraryResource_archive_consistency"\s+CHECK \("state" = 'ARCHIVED' OR "archivedAt" IS NULL\)/
    );
  });

  it("does not rewrite existing catalog or content rows", async () => {
    const sql = await migration();
    expect(sql).not.toMatch(/\bUPDATE\b/i);
    expect(sql).not.toMatch(/\bINSERT\b/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bALTER\s+TABLE\s+"(WorkspacePaper|Document|DocumentVersion|Paper|PaperFile)"/i);
  });
});
