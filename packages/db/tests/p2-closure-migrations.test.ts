import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * P2-T06 closure guards. Runtime PostgreSQL rehearsal proves apply/re-apply and
 * drift separately; this static check prevents a later edit from silently
 * dropping the P2 migration history or the legacy compatibility columns.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(here, "../prisma/migrations");
const schemaPath = resolve(here, "../prisma/schema.prisma");

const P2_TOPIC_MIGRATIONS = [
  "20261124150000_topic_hierarchy",
  "20261125120000_topic_graph_relations",
  "20261125160000_topic_archive_batch"
];

describe("P2-T06 closure — migration inventory", () => {
  it("keeps the complete P2 migration chain and at least the documented 30+ history", async () => {
    const entries = await readdir(migrationsDir, { withFileTypes: true });
    const migrations = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(migrations.length).toBeGreaterThanOrEqual(35);

    // Later phases append migrations after P2. Preserve the P2 chain in order
    // rather than requiring it to remain the terminal three entries.
    const p2First = P2_TOPIC_MIGRATIONS[0] as string;
    const p2Start = migrations.indexOf(p2First);
    expect(p2Start).toBeGreaterThanOrEqual(0);
    expect(migrations.slice(p2Start, p2Start + P2_TOPIC_MIGRATIONS.length)).toEqual(
      P2_TOPIC_MIGRATIONS
    );
  });

  it("keeps PostgreSQL as the migration provider", async () => {
    const lock = await readFile(resolve(migrationsDir, "migration_lock.toml"), "utf8");
    expect(lock).toMatch(/provider\s*=\s*"postgresql"/);
  });

  it("never drops the legacy compatibility arrays or canonical topic tables", async () => {
    const entries = await readdir(migrationsDir, { withFileTypes: true });
    const sql = (
      await Promise.all(
        entries
          .filter((entry) => entry.isDirectory())
          .map((entry) => readFile(resolve(migrationsDir, entry.name, "migration.sql"), "utf8"))
      )
    ).join("\n");

    expect(sql).not.toMatch(/DROP\s+COLUMN\s+"topics"/i);
    expect(sql).not.toMatch(/DROP\s+COLUMN\s+"keywords"/i);
    expect(sql).not.toMatch(/DROP\s+COLUMN\s+"tags"/i);
    expect(sql).not.toMatch(/DROP\s+TABLE\s+"Topic"/i);
    expect(sql).not.toMatch(/DROP\s+TABLE\s+"WorkspacePaperTopic"/i);
    expect(sql).not.toMatch(/DROP\s+TABLE\s+"TopicRelation"/i);
  });

  it("keeps the legacy arrays and canonical models in the Prisma schema", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model ResearchPreferences \{[\s\S]*topics\s+String\[\]/);
    expect(schema).toMatch(/model ResearchPreferences \{[\s\S]*keywords\s+String\[\]/);
    expect(schema).toMatch(/model WorkspacePaper \{[\s\S]*tags\s+String\[\]/);
    expect(schema).toMatch(/model Topic \{/);
    expect(schema).toMatch(/model WorkspacePaperTopic \{/);
    expect(schema).toMatch(/model TopicRelation \{/);
    expect(schema).toMatch(/enum TopicRelationType \{[\s\S]*RELATED_TO[\s\S]*PREREQUISITE_OF/);
  });
});
