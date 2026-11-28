import { describe, expect, it, vi } from "vitest";
import { createWorker, type WorkerLogEvent } from "./worker";
import { makeTask, fakeDb, allowAllWorkspaces } from "./test-db";
import type { WorkerConfig } from "./config";

const config: WorkerConfig = {
  concurrency: 2,
  pollIntervalMs: 1_000,
  staleAfterMs: 10_000,
  heartbeatMs: 15_000,
  shutdownGraceMs: 1_000,
  maxAttempts: 3
};

function harness(initial = [makeTask({ runAfter: new Date(0) })]) {
  const { db, rows } = fakeDb(initial);
  const logs: WorkerLogEvent[] = [];
  const worker = createWorker({ validateWorkspace: allowAllWorkspaces, db, config, workerId: "w-test", logger: (e) => logs.push(e) });
  return { db, rows, logs, worker };
}

describe("task worker", () => {
  it("executes a task, completes it and records a completion activity", async () => {
    const handler = vi.fn(async () => ({ ok: true }));
    const { db, rows, logs } = harness();
    const worker = createWorker({ validateWorkspace: allowAllWorkspaces,
      db, config, workerId: "w-test",
      handlers: { "infrastructure.noop": handler },
      logger: (e) => logs.push(e)
    });

    expect(await worker.runOnce()).toBe(1);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rows.get("t1")).toMatchObject({ status: "COMPLETED", progress: 100, result: { ok: true } });
    expect(logs.some((l) => l.event === "task_completed")).toBe(true);
    expect((db.activity.create as ReturnType<typeof vi.fn>).mock.calls[0]?.[0].data).toMatchObject({ type: "TASK_COMPLETED" });
  });

  it("retries a failed handler with backoff, then completes on the next attempt", async () => {
    let attempts = 0;
    const handler = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary Bearer sk-secret-123456 failure");
      return { ok: true };
    });
    const { db, rows, logs } = harness();
    const worker = createWorker({ validateWorkspace: allowAllWorkspaces,
      db, config, workerId: "w-retry",
      handlers: { "infrastructure.noop": handler },
      logger: (e) => logs.push(e)
    });

    expect(await worker.runOnce()).toBe(1);
    expect(rows.get("t1")).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(rows.get("t1")!.lastError).not.toContain("sk-secret-123456");
    expect(rows.get("t1")!.runAfter.getTime()).toBeGreaterThan(Date.now());
    expect(logs.some((l) => l.event === "task_retry_scheduled")).toBe(true);

    // Advance the scheduled retry into the past and run again.
    rows.get("t1")!.runAfter = new Date(0);
    expect(await worker.runOnce()).toBe(1);
    expect(rows.get("t1")).toMatchObject({ status: "COMPLETED", attempts: 2 });
  });

  it("isolates handler failures: one bad task does not stop the others", async () => {
    const { db, rows } = fakeDb([
      makeTask({ id: "bad", runAfter: new Date(0), type: "bad.type" }),
      makeTask({ id: "good", runAfter: new Date(0) })
    ]);
    const worker = createWorker({ validateWorkspace: allowAllWorkspaces,
      db, config, workerId: "w-iso",
      handlers: {
        "bad.type": async () => { throw new Error("boom"); },
        "infrastructure.noop": async () => ({ ok: true })
      },
      logger: () => {}
    });
    expect(await worker.runOnce(2)).toBe(2);
    expect(rows.get("bad")?.status).toBe("PENDING"); // failed then scheduled for retry
    expect(rows.get("good")?.status).toBe("COMPLETED");
  });

  it("never resurrects a task cancelled while its handler was running", async () => {
    const { db, rows } = fakeDb([makeTask({ runAfter: new Date(0) })]);
    let finish: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    const worker = createWorker({ validateWorkspace: allowAllWorkspaces,
      db, config, workerId: "w-cancel",
      handlers: {
        "infrastructure.noop": async () => {
          rows.get("t1")!.status = "CANCELLED"; // simulate an API cancellation mid-run
          finish!();
          await gate;
          return { ok: true };
        }
      },
      logger: () => {}
    });
    await worker.runOnce();
    expect(rows.get("t1")?.status).toBe("CANCELLED");
  });

  it("prevents duplicate execution when two workers race for one task", async () => {
    const { db, rows } = fakeDb([makeTask({ runAfter: new Date(0) })]);
    const handler = vi.fn(async () => ({ ok: true }));
    const a = createWorker({ validateWorkspace: allowAllWorkspaces, db, config, workerId: "w-a", handlers: { "infrastructure.noop": handler }, logger: () => {} });
    const b = createWorker({ validateWorkspace: allowAllWorkspaces, db, config, workerId: "w-b", handlers: { "infrastructure.noop": handler }, logger: () => {} });
    await Promise.all([a.runOnce(), b.runOnce()]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rows.get("t1")?.status).toBe("COMPLETED");
  });

  it("claims stale RUNNING work after a crashed worker", async () => {
    const stale = makeTask({ id: "stale", status: "RUNNING", lockedAt: new Date(0), lockedBy: "dead", runAfter: new Date(0), attempts: 1 });
    const { db, rows } = fakeDb([stale]);
    const worker = createWorker({ validateWorkspace: allowAllWorkspaces,
      db, config, workerId: "w-recover",
      handlers: { "infrastructure.noop": async () => ({ ok: true }) },
      logger: () => {}
    });
    expect(await worker.runOnce()).toBe(1);
    expect(rows.get("stale")).toMatchObject({ status: "COMPLETED", attempts: 2, lockedBy: null });
  });

  it("releases its own RUNNING tasks on graceful shutdown", async () => {
    const running = makeTask({ status: "RUNNING", lockedAt: new Date(), lockedBy: "w-test", attempts: 1 });
    const { rows, worker } = harness([running]);
    await worker.stop();
    expect(rows.get("t1")).toMatchObject({ status: "PENDING", lockedBy: null });
  });

  // --- P1-T10-A: mandatory workspace validation ---------------------------
  it("refuses to be constructed without a workspace validator (fail closed)", () => {
    const { db } = fakeDb();
    // @ts-expect-error - exercise the runtime guard for JavaScript callers too
    expect(() => createWorker({ db, config, workerId: "w-none", logger: () => {} })).toThrow(
      /Workspace validator is required/
    );
  });

  it("does not execute a task when the validator reports an invalid workspace", async () => {
    const { db, rows } = fakeDb([makeTask({ runAfter: new Date(0) })]);
    const logs: WorkerLogEvent[] = [];
    const handler = vi.fn(async () => ({ ok: true }));
    const worker = createWorker({
      db, config, workerId: "w-invalid", logger: (e) => logs.push(e),
      handlers: { "infrastructure.noop": handler },
      validateWorkspace: async () => ({ ok: false, reason: "workspace archived" })
    });
    expect(await worker.runOnce()).toBe(1);
    expect(handler).not.toHaveBeenCalled();
    expect(rows.get("t1")?.status).toBe("FAILED"); // authorization failure does not execute or retry
    expect(logs.some((l) => l.event === "task_workspace_invalid" && l.reason === "workspace archived")).toBe(true);
  });

  it("fails closed when the validator itself throws", async () => {
    const { db, rows } = fakeDb([makeTask({ runAfter: new Date(0) })]);
    const logs: WorkerLogEvent[] = [];
    const handler = vi.fn(async () => ({ ok: true }));
    const worker = createWorker({
      db, config, workerId: "w-throw", logger: (e) => logs.push(e),
      handlers: { "infrastructure.noop": handler },
      validateWorkspace: async () => { throw new Error("validator db unavailable"); }
    });
    expect(await worker.runOnce()).toBe(1);
    expect(handler).not.toHaveBeenCalled();
    expect(rows.get("t1")?.status).toBe("FAILED");
    expect(logs.some((l) => l.event === "task_workspace_invalid")).toBe(true);
  });

  it("executes a task when the validator reports a valid workspace", async () => {
    const { db, rows } = fakeDb([makeTask({ runAfter: new Date(0) })]);
    const handler = vi.fn(async () => ({ ok: true }));
    const validator = vi.fn(async () => ({ ok: true as const }));
    const worker = createWorker({
      db, config, workerId: "w-valid", logger: () => {},
      handlers: { "infrastructure.noop": handler }, validateWorkspace: validator
    });
    expect(await worker.runOnce()).toBe(1);
    expect(validator).toHaveBeenCalledWith({ workspaceId: "ws-1", task: expect.objectContaining({ id: "t1" }) });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(rows.get("t1")?.status).toBe("COMPLETED");
  });
});
