import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAgentConfig } from "./config";
import type { AdminResult } from "./sandbox/admin";

const mocks = vi.hoisted(() => ({
  runHermesAdmin: vi.fn<(...args: unknown[]) => Promise<AdminResult>>(),
  hasPersistentHome: vi.fn<(...args: unknown[]) => Promise<boolean>>(),
  recordAuditSafe: vi.fn(async () => undefined)
}));
const { runHermesAdmin, hasPersistentHome, recordAuditSafe } = mocks;

vi.mock("./sandbox/admin", () => ({ runHermesAdmin: mocks.runHermesAdmin, hasPersistentHome: mocks.hasPersistentHome }));
vi.mock("../audit", () => ({ recordAuditSafe: mocks.recordAuditSafe }));

import { decidePendingWrite, getAgentMemoryOverview } from "./memory";

function config(overrides: Record<string, string> = {}) {
  return readAgentConfig({
    AGENT_ENABLED: "true",
    AGENT_INTERNAL_SECRET: "m9c-memory-secret-".padEnd(40, "x"),
    AGENT_SANDBOX_DRIVER: "oci",
    AGENT_OCI_RUNTIME: "/bin/true",
    AGENT_OCI_ROOTFS: "/tmp/rootfs",
    AGENT_OCI_SECCOMP: "/tmp/seccomp.json",
    ...overrides
  });
}

beforeEach(() => {
  runHermesAdmin.mockReset();
  hasPersistentHome.mockReset();
  recordAuditSafe.mockClear();
});

describe("M9-C native memory overview", () => {
  it("redacts secret-shaped memory and pending summaries", async () => {
    hasPersistentHome.mockResolvedValue(true);
    runHermesAdmin.mockImplementation(async (...args: unknown[]) => {
      const command = (args[2] as string[])[0];
      if (command === "memory-read") {
        return {
          ok: true,
          memory: { enabled: true, entries: ["use sk-abcdefghijklmnopqrstuvwx"], charLimit: 2200, charCount: 30 },
          user: { enabled: true, entries: ["prefers citations"], charLimit: 1375, charCount: 17 }
        };
      }
      if (command === "pending-list") {
        return {
          ok: true,
          pending: {
            memory: [
              {
                id: "p1",
                subsystem: "memory",
                action: "add",
                summary: "add token sk-abcdefghijklmnopqrstuvwx",
                origin: "foreground",
                createdAt: 1,
                secretDetected: true
              }
            ],
            skills: []
          }
        };
      }
      return { ok: true, skills: [{ name: "literature-review", description: "d", category: "researchflow", origin: "researchflow-bundled", status: "unique" }] };
    });

    const overview = await getAgentMemoryOverview({ config: config(), userId: "user-a" });
    expect(overview.available).toBe(true);
    expect(overview.memory?.entries[0]?.secretDetected).toBe(true);
    expect(overview.memory?.entries[0]?.text).not.toContain("sk-abcdefghijklmnopqrstuvwx");
    expect(overview.pending[0]?.summary).not.toContain("sk-abcdefghijklmnopqrstuvwx");
    expect(overview.skills[0]?.origin).toBe("researchflow-bundled");
  });

  it("reports unavailable when no persistent home exists", async () => {
    hasPersistentHome.mockResolvedValue(false);
    const overview = await getAgentMemoryOverview({ config: config(), userId: "user-a" });
    expect(overview.available).toBe(false);
    expect(overview.reason).toBe("persistent-home-not-provisioned");
  });

  it("reports disabled when both native subsystems are off", async () => {
    const overview = await getAgentMemoryOverview({
      config: config({ AGENT_MEMORY_ENABLED: "false", AGENT_SKILLS_ENABLED: "false" }),
      userId: "user-a"
    });
    expect(overview.enabled).toBe(false);
  });
});

describe("M9-C native write approval", () => {
  it("refuses approval of a secret-shaped pending write before invoking the applier", async () => {
    runHermesAdmin.mockResolvedValue({
      ok: true,
      detail: { id: "p1", secretDetected: true, summary: "add sk-abcdefghijklmnopqrstuvwx" }
    });
    await expect(
      decidePendingWrite({
        config: config(),
        userId: "user-a",
        workspaceId: "ws",
        workspaceName: "Workspace",
        subsystem: "memory",
        pendingId: "p1",
        decision: "approve"
      })
    ).rejects.toThrow(/credential-shaped/i);
    expect(runHermesAdmin).toHaveBeenCalledTimes(1);
    expect(recordAuditSafe).toHaveBeenCalledWith(expect.objectContaining({ action: "AGENT_APPROVAL_DECIDED" }));
  });

  it("delegates a clean approval to the native applier", async () => {
    runHermesAdmin
      .mockResolvedValueOnce({ ok: true, detail: { id: "p1", secretDetected: false } })
      .mockResolvedValueOnce({ ok: true, applied: true, id: "p1", subsystem: "memory" });
    await expect(
      decidePendingWrite({
        config: config(),
        userId: "user-a",
        workspaceId: "ws",
        workspaceName: "Workspace",
        subsystem: "memory",
        pendingId: "p1",
        decision: "approve"
      })
    ).resolves.toEqual({ ok: true, decision: "approve" });
    expect(runHermesAdmin).toHaveBeenLastCalledWith(expect.anything(), "user-a", ["pending-approve", "memory", "p1"]);
  });
});
