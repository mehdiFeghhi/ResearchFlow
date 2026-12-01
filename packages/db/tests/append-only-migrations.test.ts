import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static guard for database-enforced append-only invariants. The behavioural
 * proof runs against a disposable PostgreSQL instance (see the P1 closure
 * evidence); this test prevents the migration itself from silently losing the
 * triggers that make the invariant real.
 */
const here = dirname(fileURLToPath(import.meta.url));

async function migration(name: string): Promise<string> {
  return readFile(resolve(here, "../prisma/migrations", name, "migration.sql"), "utf8");
}

describe("append-only migration guards", () => {
  it("AuditEvent blocks update, delete and truncate at the database level", async () => {
    const sql = await migration("20261123120000_audit_append_only");
    expect(sql).toMatch(/BEFORE UPDATE ON "AuditEvent"/);
    expect(sql).toMatch(/BEFORE DELETE ON "AuditEvent"/);
    expect(sql).toMatch(/BEFORE TRUNCATE ON "AuditEvent"/);
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });

  it("MigrationIssueEvent blocks update, delete and truncate at the database level", async () => {
    const sql = await migration("20261124130000_migration_issue_event_append_only");
    expect(sql).toMatch(/BEFORE UPDATE ON "MigrationIssueEvent"/);
    expect(sql).toMatch(/BEFORE DELETE ON "MigrationIssueEvent"/);
    expect(sql).toMatch(/BEFORE TRUNCATE ON "MigrationIssueEvent"/);
    expect(sql).toMatch(/RAISE EXCEPTION/);
  });
});
