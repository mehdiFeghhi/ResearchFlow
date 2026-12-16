import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  drainAuditSpool,
  getAuditSpoolBacklog,
  readAuditSpool,
  readAuditSpoolDrainIntervalMs,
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
    expect(result).toMatchObject({ drained: 1, deduplicated: 0, failed: 1, remaining: 1 });
    expect(create).toHaveBeenCalledTimes(2);

    const remaining = readAuditSpool(directory);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.entry.data.targetId).toBe("retry");
    expect(result.errors[0]).toContain("database still down");
  });


  it("uses each entry's spoolId as the audit row id and treats P2002 as an already-delivered duplicate", async () => {
    spoolAuditEvent(event("ambiguous"), { directory });
    const [entry] = readAuditSpool(directory);
    expect(entry?.entry.spoolId).toMatch(/^[0-9a-f-]{36}$/);

    const create = vi.fn(async () => {
      throw Object.assign(new Error("unique constraint"), { code: "P2002" });
    });
    const result = await drainAuditSpool({ auditEvent: { create } }, { directory });
    expect(result).toEqual({ drained: 0, deduplicated: 1, failed: 0, remaining: 0, errors: [] });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({ id: entry?.entry.spoolId, targetId: "ambiguous" })
    });
    expect(getAuditSpoolBacklog(directory)).toBe(0);
  });

  it("preserves corrupt spool lines verbatim while draining valid entries", async () => {
    spoolAuditEvent(event("valid"), { directory });
    const [entry] = readAuditSpool(directory);
    const file = entry!.file;
    appendFileSync(file, "{not valid json}\n", "utf8");
    const create = vi.fn(async () => ({ id: "ok" }));
    const result = await drainAuditSpool({ auditEvent: { create } }, { directory });
    expect(result).toEqual({ drained: 1, deduplicated: 0, failed: 0, remaining: 0, errors: [] });
    expect(readFileSync(file, "utf8")).toBe("{not valid json}\n");
  });

  it("prevents concurrent drains from rewriting the same spool file", async () => {
    spoolAuditEvent(event("slow"), { directory });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const create = vi.fn(async () => {
      await gate;
      return { id: "ok" };
    });
    const first = drainAuditSpool({ auditEvent: { create } }, { directory });
    // Let the first drain acquire its locks and enter create.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await drainAuditSpool({ auditEvent: { create } }, { directory });
    expect(second.drained).toBe(0);
    expect(second.errors[0]).toContain("already in progress");
    release();
    await expect(first).resolves.toEqual({ drained: 1, deduplicated: 0, failed: 0, remaining: 0, errors: [] });
    const leftovers = readdirSync(directory).filter((name) => name.endsWith(".lock"));
    expect(leftovers).toEqual([]);
  });

  it("parses the periodic drain interval with safe bounds", () => {
    expect(readAuditSpoolDrainIntervalMs({})).toBe(60_000);
    expect(readAuditSpoolDrainIntervalMs({ AUDIT_SPOOL_DRAIN_INTERVAL_MS: "0" })).toBe(0);
    expect(readAuditSpoolDrainIntervalMs({ AUDIT_SPOOL_DRAIN_INTERVAL_MS: "1000" })).toBe(5_000);
    expect(() => readAuditSpoolDrainIntervalMs({ AUDIT_SPOOL_DRAIN_INTERVAL_MS: "nope" })).toThrow(
      /AUDIT_SPOOL_DRAIN_INTERVAL_MS/
    );
  });

  it("is idempotent when the spool is empty", async () => {
    const create = vi.fn();
    await expect(drainAuditSpool({ auditEvent: { create } }, { directory })).resolves.toEqual({
      drained: 0,
      deduplicated: 0,
      failed: 0,
      remaining: 0,
      errors: []
    });
    expect(create).not.toHaveBeenCalled();
  });
});
