import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261210170000_m2_multilingual_lexical/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");

describe("M2 multilingual lexical migration", () => {
  it("adds nullable normalized text and explicit version fields", async () => {
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).toMatch(/ADD COLUMN "searchText" TEXT/);
    expect(sql).toMatch(/ADD COLUMN "searchNormalizationVersion" TEXT/);
    expect(sql).toMatch(/DocumentChunk_search_normalization_pair/);
  });

  it("indexes normalized text with a legacy-text fallback", async () => {
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).toMatch(/COALESCE\(NEW\."searchText", NEW\."text", ''\)/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE OF "text", "searchText"/);
  });

  it("uses no extension, external service or destructive backfill", async () => {
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).not.toMatch(/\bCREATE\s+EXTENSION\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bQdrant\b/i);
    expect(sql).not.toMatch(/\bpg_trgm\b/i);
    expect(sql).not.toMatch(/\bunaccent\b/i);
  });

  it("models the fields in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/searchText\s+String\?/);
    expect(schema).toMatch(/searchNormalizationVersion String\?/);
  });
});
