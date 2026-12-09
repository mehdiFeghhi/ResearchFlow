import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * Project Manager V1 migration guard.
 *
 * Static checks run everywhere. The live checks are skipped unless
 * `PM_V1_TEST_DATABASE_URL` points at a disposable database with the full
 * migration history applied.
 */
const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(here, "../prisma/migrations");
const schemaPath = resolve(here, "../prisma/schema.prisma");
const migrationPath = resolve(
  migrationsDir,
  "20261208120000_project_manager_v1/migration.sql"
);

const databaseUrl = process.env.PM_V1_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describe("Project Manager V1 migration (static)", () => {
  it("adds the Project Lead enum, columns and indexes", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(/model Project \{[\s\S]*leadMembershipId String\?/);
    expect(schema).toMatch(/model Project \{[\s\S]*leadNameSnapshot String\?/);
    expect(schema).toMatch(/@@index\(\[workspaceId, leadMembershipId\]\)/);
    expect(schema).toMatch(/model ResearchTask \{[\s\S]*projectId\s+String\?/);
    expect(schema).toMatch(
      /@@index\(\[workspaceId, projectId, archivedAt, status\]\)/
    );
    expect(schema).toMatch(/PROJECT_LEAD_ASSIGNED/);
    expect(schema).toMatch(/PROJECT_LEAD_REASSIGNED/);
    expect(schema).toMatch(/PROJECT_LEAD_REMOVED/);
  });

  it("hardens LibraryResourceProject and keeps Project/WorkspacePaper restricted", async () => {
    const schema = await readFile(schemaPath, "utf8");
    expect(schema).toMatch(
      /model LibraryResourceProject \{[\s\S]*project\s+Project\s+@relation\([^)]*onDelete: Restrict/
    );
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).toContain('DROP CONSTRAINT "LibraryResourceProject_workspaceId_projectId_fkey"');
    expect(sql).toMatch(
      /ADD CONSTRAINT "LibraryResourceProject_workspaceId_projectId_fkey"[\s\S]*ON DELETE RESTRICT/
    );
    expect(sql).toMatch(
      /ADD CONSTRAINT "ResearchTask_workspaceId_projectId_fkey"[\s\S]*ON DELETE RESTRICT/
    );
  });

  it("ships the lead snapshot CHECK and both database triggers", async () => {
    const sql = await readFile(migrationPath, "utf8");
    expect(sql).toContain('"Project_lead_snapshot_check"');
    expect(sql).toContain('CREATE TRIGGER "Project_lead_membership_guard"');
    expect(sql).toContain('CREATE TRIGGER "WorkspaceMembership_clear_project_lead_on_delete"');
    expect(sql).toContain('CREATE TRIGGER "WorkspaceMembership_clear_project_lead_on_disable"');
    // A BEFORE UPDATE trigger that returned OLD would cancel the disable.
    expect(sql).toMatch(/IF TG_OP = 'DELETE' THEN[\s\S]*RETURN OLD;[\s\S]*END IF;[\s\S]*RETURN NEW;/);
  });
});

describeDb("Project Manager V1 migration (live database)", () => {
  it("has the columns, FKs, triggers, CHECK and enum values", async () => {
    const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    try {
      const columns = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
        SELECT table_name, column_name
          FROM information_schema.columns
         WHERE (table_name = 'Project' AND column_name IN ('leadMembershipId', 'leadNameSnapshot'))
            OR (table_name = 'ResearchTask' AND column_name = 'projectId')
      `;
      expect(columns).toHaveLength(3);

      const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
        SELECT tgname FROM pg_trigger
         WHERE NOT tgisinternal
           AND tgname IN (
             'Project_lead_membership_guard',
             'WorkspaceMembership_clear_project_lead_on_delete',
             'WorkspaceMembership_clear_project_lead_on_disable'
           )
      `;
      expect(triggers).toHaveLength(3);

      const checks = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname FROM pg_constraint
         WHERE conname = 'Project_lead_snapshot_check'
      `;
      expect(checks).toHaveLength(1);

      const labels = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
        SELECT enumlabel FROM pg_enum e
          JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = 'ActivityType'
           AND enumlabel LIKE 'PROJECT_%'
      `;
      expect(labels.map((row) => row.enumlabel).sort()).toEqual(
        [
          "PROJECT_ARCHIVED",
          "PROJECT_CREATED",
          "PROJECT_DELETED",
          "PROJECT_LEAD_ASSIGNED",
          "PROJECT_LEAD_REASSIGNED",
          "PROJECT_LEAD_REMOVED",
          "PROJECT_RESTORED",
          "PROJECT_TASK_ASSOCIATED",
          "PROJECT_TASK_MOVED",
          "PROJECT_TASK_REMOVED",
          "PROJECT_UPDATED"
        ].sort()
      );

      const fks = await prisma.$queryRaw<Array<{ conname: string; confdeltype: string }>>`
        SELECT conname, confdeltype FROM pg_constraint
         WHERE conname IN (
           'ResearchTask_workspaceId_projectId_fkey',
           'LibraryResourceProject_workspaceId_projectId_fkey',
           'Project_leadMembershipId_fkey'
         )
      `;
      const byName = new Map(fks.map((row) => [row.conname, row.confdeltype]));
      expect(byName.get("ResearchTask_workspaceId_projectId_fkey")).toBe("r");
      expect(byName.get("LibraryResourceProject_workspaceId_projectId_fkey")).toBe("r");
      expect(byName.get("Project_leadMembershipId_fkey")).toBe("n");
    } finally {
      await prisma.$disconnect();
    }
  });
});
