import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * T3-3 static guard for the chunk-persistence migration and schema.
 *
 * Behaviour is proved against a disposable PostgreSQL instance in
 * `chunk-persistence.db.test.ts`; this test fails fast if the migration loses a
 * tenancy/lifecycle guarantee or introduces a forbidden subsystem.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261206120000_t3_3_chunk_persistence/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

describe("T3-3 chunk persistence migration", () => {
  it("creates the chunk-set and chunk tables and the lifecycle enum", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TYPE "ChunkSetStatus" AS ENUM \('BUILDING', 'READY', 'FAILED'\)/);
    expect(sql).toMatch(/CREATE TABLE "ChunkSet"/);
    expect(sql).toMatch(/CREATE TABLE "DocumentChunk"/);
  });

  it("adds only the active chunk-set pointer", async () => {
    const sql = await migration();
    expect(sql).toMatch(/ALTER TABLE "DocumentVersion" ADD COLUMN\s+"activeChunkSetId" TEXT/);
    expect(sql).not.toMatch(/ADD COLUMN\s+"activeVersionId"/);
    expect(sql).not.toMatch(/\bEmbedding\b/);
  });

  it("uses composite tenant foreign keys for every chunk relationship", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "documentVersionId"\) REFERENCES "DocumentVersion"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "documentVersionId", "extractionRunId"\) REFERENCES "ExtractionRun"\("workspaceId", "documentVersionId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "chunkSetId", "documentVersionId", "extractionRunId"\) REFERENCES "ChunkSet"\("workspaceId", "id", "documentVersionId", "extractionRunId"\)/
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "ExtractedPage_workspaceId_extractionRunId_id_pageNumber_key"/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "extractionRunId", "pageId", "pageNumber"\) REFERENCES "ExtractedPage"\("workspaceId", "extractionRunId", "id", "pageNumber"\)/
    );
  });

  it("pins the active chunk set to the same Workspace, version and run", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "id", "activeChunkSetId"\) REFERENCES "ChunkSet"\("workspaceId", "documentVersionId", "id"\)/
    );
    expect(sql).toMatch(/activeChunkSetId must reference a READY ChunkSet/);
    expect(sql).toMatch(/activeChunkSetId must be built from the active ExtractionRun/);
  });

  it("enforces the chunk-set state machine and terminal immutability", async () => {
    const sql = await migration();
    expect(sql).toMatch(/ChunkSet must be created in BUILDING state/);
    expect(sql).toMatch(/Invalid ChunkSet state transition/);
    expect(sql).toMatch(/READY ChunkSet requires at least one DocumentChunk/);
    expect(sql).toMatch(/ChunkSet terminal state is immutable/);
    expect(sql).toMatch(/NEW\."updatedAt" IS DISTINCT FROM OLD\."updatedAt"/);
    expect(sql).toMatch(/ChunkSet identity and provenance are immutable/);
  });

  it("enforces chunk immutability and parent-BUILDING write guard", async () => {
    const sql = await migration();
    expect(sql).toMatch(/DocumentChunk rows are immutable/);
    expect(sql).toMatch(/BEFORE UPDATE ON "DocumentChunk"/);
    expect(sql).toMatch(/BEFORE INSERT OR DELETE ON "DocumentChunk"/);
    expect(sql).toMatch(/while its ChunkSet is BUILDING/);
    expect(sql).toMatch(/FOR UPDATE/);
    expect(sql).toMatch(/Completed ChunkSet cannot be deleted directly/);
  });

  it("derives the GIN-indexed search vector from immutable text", async () => {
    const sql = await migration();
    expect(sql).toMatch(/"searchVector" tsvector/);
    expect(sql).toMatch(/USING GIN \("searchVector"\)/);
    expect(sql).toMatch(/to_tsvector\('simple', COALESCE\(NEW\."text", ''\)\)/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE OF "text" ON "DocumentChunk"/);
  });

  it("adds domain CHECK constraints", async () => {
    const sql = await migration();
    expect(sql).toMatch(/DocumentChunk_ord_nonnegative/);
    expect(sql).toMatch(/DocumentChunk_pageNumber_positive/);
    expect(sql).toMatch(/DocumentChunk_page_range/);
    expect(sql).toMatch(/CHECK \("endPage" = "pageNumber"\)/);
    expect(sql).toMatch(/DocumentChunk_tokenCount_positive/);
    expect(sql).toMatch(/DocumentChunk_char_range/);
  });

  it("is additive and introduces no vector/embedding/retrieval subsystem", async () => {
    const sql = await migration();
    expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDROP\s+COLUMN\b/i);
    expect(sql).not.toMatch(/\bCREATE\s+EXTENSION\b/i);
    expect(sql).not.toMatch(/\bpgvector\b/i);
    expect(sql).not.toMatch(/\bQdrant\b/i);
    expect(sql).not.toMatch(/\bEmbedding\b/);
    expect(sql).not.toMatch(/\bvector\s*\(/i);
  });

  it("models the chunk entities and nullable pointer in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/enum ChunkSetStatus \{[\s\S]*BUILDING[\s\S]*READY[\s\S]*FAILED/);
    expect(schema).toMatch(/model ChunkSet \{[\s\S]*workspaceId\s+String/);
    expect(schema).toMatch(/model DocumentChunk \{[\s\S]*workspaceId\s+String/);
    expect(schema).toMatch(/model DocumentVersion \{[\s\S]*activeChunkSetId String\?/);
    expect(schema).toMatch(/@@unique\(\[workspaceId, documentVersionId, id\]\)/);
    expect(schema).toMatch(/@@unique\(\[workspaceId, id, documentVersionId, extractionRunId\]\)/);
    expect(schema).toMatch(/searchVector\s+Unsupported\("tsvector"\)\?/);
    expect(schema).toMatch(/@@index\(\[searchVector\], type: Gin\)/);
    // T3-3's own migration introduced no embedding model (asserted above on the
    // migration SQL). T3-5 later adds `EmbeddingGeneration`/`Embedding` in a
    // separate additive migration, so the global schema is no longer expected to
    // be embedding-free.
  });
});
