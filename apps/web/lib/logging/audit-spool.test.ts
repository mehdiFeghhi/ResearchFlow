import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  drainAuditSpool,
  getAuditSpoolBacklog,
  readAuditSpool,
  spoolAuditEvent
} from "./audit-spool";

const originalEnv = { ...process.env };
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "researchflow-audit-spool-test-"));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.AUDIT_SPOOL_DIR = directory;
  process.env.LOG_LEVEL = "ERROR";
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  process.env = { ...originalEnv };
});

function event(id: string): Prisma.AuditEventUncheckedCreateInput {
  return {
    workspaceId: "w1",
    workspaceName: "Workspace",
    actorId: "u1",
    actorName: "Owner",
    action: "WORKSPACE_CREATED",
    event: "WORKSPACE_CREATED",
    outcome: "SUCCESS",
    targetType: "Workspace",
    targetId: id
  };
}

describe("durable audit spool", () => {
  it("fsyncs the complete payload and reports backlog", () => {
    spoolAuditEvent(event("w1"), { directory });
    spoolAuditEvent(event("w2"), { directory });
    expect(getAuditSpoolBacklog(directory)).toBe(2);
    const entries = readAuditSpool(directory);
    expect(entries.map((entry) => entry.entry.data.targetId)).toEqual(["w1", "w2"]);
    expect(entries[0]?.entry.spooledAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("drains successful entries and keeps failures for a later retry", async () => {
    spoolAuditEvent(event("ok"), { directory });
    spoolAuditEvent(event("retry"), { directory });
    const create = vi.fn(async ({ data }: { data: Prisma.AuditEventUncheckedCreateInput }) => {
      if (data.targetId === "retry") throw new Error("database still down");
      return { id: "audit-1" };
    });

    const result = await drainAuditSpool({ auditEvent: { create } }, { directory });
    expect(result).toMatchObject({ drained: 1, failed: 1, remaining: 1 });
    expect(create).toHaveBeenCalledTimes(2);

    const remaining = readAuditSpool(directory);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.entry.data.targetId).toBe("retry");
    expect(result.errors[0]).toContain("database still down");
  });

  it("is idempotent when the spool is empty", async () => {
    const create = vi.fn();
    await expect(drainAuditSpool({ auditEvent: { create } }, { directory })).resolves.toEqual({
      drained: 0,
      failed: 0,
      remaining: 0,
      errors: []
    });
    expect(create).not.toHaveBeenCalled();
  });
});
