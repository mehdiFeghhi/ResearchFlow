import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { auditEvent: { create: vi.fn() } }
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

const {
  AuditDeliveryError,
  buildAuditEventData,
  recordAudit,
  recordAuditSafe,
  sanitizeAuditMetadata
} = await import("./audit");
const { getAuditSpoolBacklog } = await import("./logging/audit-spool");
const { runWithLogContext } = await import("./logging/context");

const originalEnv = { ...process.env };
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "researchflow-audit-test-"));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.AUDIT_SPOOL_DIR = directory;
  process.env.LOG_LEVEL = "CRITICAL";
  vi.clearAllMocks();
  prismaMock.auditEvent.create.mockResolvedValue({ id: "audit-1" });
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  process.env = { ...originalEnv };
});

const params = {
  workspaceId: "w1",
  workspaceName: "Workspace",
  actor: { id: "u1", name: "Owner" },
  action: "WORKSPACE_CREATED" as const,
  targetType: "Workspace",
  targetId: "w1",
  metadata: { password: "hunter2", title: "safe" }
};

describe("canonical audit writer", () => {
  it("builds immutable, content-free data with correlation and a stable event id", () => {
    const data = runWithLogContext({ requestId: "req_1", traceId: "a".repeat(32) }, () =>
      buildAuditEventData({ ...params, subsystem: "AUTHORIZATION" })
    );
    expect(data).toMatchObject({
      workspaceId: "w1",
      actorId: "u1",
      action: "WORKSPACE_CREATED",
      event: "WORKSPACE_CREATED",
      outcome: "SUCCESS",
      subsystem: "AUTHORIZATION",
      requestId: "req_1",
      traceId: "a".repeat(32)
    });
    expect(data.metadata).toEqual({ title: "safe" });
  });

  it("persists through PostgreSQL and does not spool on success", async () => {
    await recordAudit(params);
    expect(prismaMock.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(getAuditSpoolBacklog(directory)).toBe(0);
  });

  it("spools the complete event and throws explicitly when PostgreSQL fails", async () => {
    prismaMock.auditEvent.create.mockRejectedValue(new Error("database unavailable"));
    await expect(recordAudit(params)).rejects.toBeInstanceOf(AuditDeliveryError);
    expect(getAuditSpoolBacklog(directory)).toBe(1);
  });

  it("recordAuditSafe never breaks the completed business operation", async () => {
    prismaMock.auditEvent.create.mockRejectedValue(new Error("database unavailable"));
    await expect(recordAuditSafe(params)).resolves.toBeUndefined();
    expect(getAuditSpoolBacklog(directory)).toBe(1);
  });

  it("rejects prompt/document content from audit metadata", () => {
    const metadata = sanitizeAuditMetadata({
      prompt: "private prompt",
      documentText: "full text",
      title: "allowed"
    });
    expect(metadata).toEqual({ title: "allowed" });
  });
});
