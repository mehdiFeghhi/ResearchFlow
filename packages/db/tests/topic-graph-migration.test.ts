import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static guard for the P2-T03 graph migration. Behavioural coverage runs
 * against PostgreSQL in `topic-graph.db.test.ts`; this test fails fast if the
 * edge model, composite tenancy FKs, uniqueness or depth-cap removal vanish.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261125120000_topic_graph_relations/migration.sql"
);
const archiveBatchMigrationPath = resolve(
  here,
  "../prisma/migrations/20261125160000_topic_archive_batch/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

describe("P2-T03 topic graph migration", () => {
  it("creates the typed TopicRelation edge table and enum", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TYPE "TopicRelationType" AS ENUM \('RELATED_TO', 'PREREQUISITE_OF'\)/);
    expect(sql).toMatch(/CREATE TABLE "TopicRelation"/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX "TopicRelation_workspaceId_type_sourceTopicId_targetTopicId_key"/);
  });

  it("uses composite workspace foreign keys for both endpoints", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "sourceTopicId"\) REFERENCES "Topic"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "targetTopicId"\) REFERENCES "Topic"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId"\) REFERENCES "Workspace"\("id"\).*ON DELETE CASCADE/s
    );
  });

  it("prevents self edges and non-canonical symmetric edges at the database level", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CONSTRAINT "TopicRelation_no_self_relation"\s+CHECK \("sourceTopicId" <> "targetTopicId"\)/
    );
    expect(sql).toMatch(
      /CONSTRAINT "TopicRelation_symmetric_order"\s+CHECK \(\s*"type" <> 'RELATED_TO'::"TopicRelationType"\s+OR "sourceTopicId" < "targetTopicId"\s*\)/s
    );
  });

  it("removes the arbitrary depth cap and keeps depth non-negative", async () => {
    const sql = await migration();
    expect(sql).toMatch(/DROP CONSTRAINT "Topic_depth_range"/);
    expect(sql).toMatch(
      /CONSTRAINT "Topic_depth_nonnegative"\s+CHECK \("depth" >= 0\)/
    );
  });

  it("keeps the TopicRelation model in Prisma", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/enum TopicRelationType \{[\s\S]*RELATED_TO[\s\S]*PREREQUISITE_OF/);
    expect(schema).toMatch(/model TopicRelation \{[\s\S]*@@unique\(\[workspaceId, type, sourceTopicId, targetTopicId\]\)/);
    expect(schema).toMatch(/model Topic \{[\s\S]*relationsFrom TopicRelation\[\]/);
  });

  it("adds archiveBatchId additively without inventing legacy membership", async () => {
    const sql = await readFile(archiveBatchMigrationPath, "utf8");
    expect(sql).toMatch(/ALTER TABLE "Topic" ADD COLUMN "archiveBatchId" TEXT;/);
    expect(sql).toMatch(
      /CREATE INDEX "Topic_workspaceId_archiveBatchId_idx"\s+ON "Topic"\("workspaceId", "archiveBatchId"\)/
    );
    expect(sql).toMatch(
      /CONSTRAINT "Topic_archive_batch_requires_timestamp"\s+CHECK \("archiveBatchId" IS NULL OR "archivedAt" IS NOT NULL\)/
    );
    // Only additive DDL: no UPDATE backfill can claim a historical batch.
    expect(sql).not.toMatch(/\bUPDATE\s+"Topic"/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bDROP\b/i);

    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/archiveBatchId String\?/);
    expect(schema).toMatch(/@@index\(\[workspaceId, archiveBatchId\]\)/);
  });
});
