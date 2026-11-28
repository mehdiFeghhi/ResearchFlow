import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static guard for the P2-T01 hierarchy migration. The behavioural proof runs
 * against a disposable PostgreSQL instance in `topic-hierarchy.db.test.ts`;
 * this test fails fast if the migration loses a structural constraint before
 * anyone reaches a database.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261124150000_topic_hierarchy/migration.sql"
);
const schemaPath = resolve(here, "../prisma/schema.prisma");

async function migration(): Promise<string> {
  return readFile(migrationPath, "utf8");
}

describe("P2-T01 topic hierarchy migration", () => {
  it("creates the canonical Topic and WorkspacePaperTopic tables", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CREATE TABLE "Topic"/);
    expect(sql).toMatch(/CREATE TABLE "WorkspacePaperTopic"/);
  });

  it("uses composite workspace foreign keys for the tree and the association", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "parentId"\) REFERENCES "Topic"\("workspaceId", "id"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "paperId"\) REFERENCES "WorkspacePaper"\("workspaceId", "paperId"\)/
    );
    expect(sql).toMatch(
      /FOREIGN KEY \("workspaceId", "topicId"\) REFERENCES "Topic"\("workspaceId", "id"\)/
    );
  });

  it("restricts deleting a topic with children or paper associations", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /"Topic_workspaceId_parentId_fkey" FOREIGN KEY \("workspaceId", "parentId"\).*ON DELETE RESTRICT/s
    );
    expect(sql).toMatch(
      /"WorkspacePaperTopic_workspaceId_topicId_fkey" FOREIGN KEY \("workspaceId", "topicId"\).*ON DELETE RESTRICT/s
    );
  });

  it("enforces no-self-parent and the depth range", async () => {
    const sql = await migration();
    expect(sql).toMatch(/CONSTRAINT "Topic_no_self_parent"\s+CHECK \("parentId" IS NULL OR "parentId" <> "id"\)/);
    expect(sql).toMatch(/CONSTRAINT "Topic_depth_range"\s+CHECK \("depth" >= 0 AND "depth" <= 8\)/);
  });

  it("adds case-insensitive partial unique indexes for roots and siblings", async () => {
    const sql = await migration();
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "Topic_root_name_ci_key"\s+ON "Topic" \("workspaceId", lower\("name"\)\)\s+WHERE "parentId" IS NULL/
    );
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX "Topic_sibling_name_ci_key"\s+ON "Topic" \("workspaceId", "parentId", lower\("name"\)\)\s+WHERE "parentId" IS NOT NULL/
    );
  });

  it("does not remove the legacy flat topic/tag fields", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model ResearchPreferences \{[\s\S]*topics\s+String\[\]/);
    expect(schema).toMatch(/model ResearchPreferences \{[\s\S]*keywords\s+String\[\]/);
    expect(schema).toMatch(/model WorkspacePaper \{[\s\S]*tags\s+String\[\]/);
  });
});
