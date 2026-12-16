import { describe, expect, it, vi } from "vitest";
import type { BackgroundTask } from "@prisma/client";
import {
  cancelTask,
  claimTask,
  completeTask,
  createTask,
  failTask,
  getTask,
  heartbeatTasks,
  listTasks,
  releaseWorkerTasks,
  reportProgress,
  requeueStaleTasks,
  retryTask,
  type TaskDb
} from "./store";

function makeTask(overrides: Partial<BackgroundTask> = {}): BackgroundTask {
  return {
    id: "t1",
    workspaceId: "ws-1",
    createdById: "u1",
    type: "infrastructure.noop",
    payload: {},
    status: "PENDING",
    idempotencyKey: null,
    runAfter: new Date(0),
    attempts: 0,
    maxAttempts: 3,
    progress: 0,
    progressMessage: null,
    lockedAt: null,
    lockedBy: null,
    lockToken: null,
    queuedAt: null,
    startedAt: null,
    finishedAt: null,
    lastError: null,
    result: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides
  } as BackgroundTask;
}

/** Small in-memory Prisma-like delegate: supports the exact filters the store uses. */
function fakeDb(initial: BackgroundTask[] = []) {
  const rows = new Map(initial.map((row) => [row.id, { ...row }]));

  const matches = (row: BackgroundTask, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, condition]) => {
      if (key === "OR") {
        return (condition as Record<string, unknown>[]).some((branch) => matches(row, branch));
      }
      const value = (row as unknown as Record<string, unknown>)[key];
      if (condition && typeof condition === "object" && !(condition instanceof Date)) {
        const c = condition as Record<string, unknown>;
        if ("in" in c) return (c.in as unknown[]).includes(value);
        if ("lte" in c) return (value as Date) <= (c.lte as Date);
        if ("lt" in c) return value === null || (value as Date) < (c.lt as Date);
        return false;
      }
      return value === condition;
    });

  const db = {
    backgroundTask: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (data.idempotencyKey && [...rows.values()].some((r) => r.workspaceId === data.workspaceId && r.idempotencyKey === data.idempotencyKey)) {
          throw Object.assign(new Error("duplicate"), { code: "P2002" });
        }
        const row = makeTask({ ...data, id: `t${rows.size + 1}` } as Partial<BackgroundTask>);
        rows.set(row.id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const key = (where.workspaceId_idempotencyKey as Record<string, string>) ?? {};
        return [...rows.values()].find((r) => r.workspaceId === key.workspaceId && r.idempotencyKey === key.idempotencyKey) ?? null;
      }),
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        const found = [...rows.values()].find((r) => matches(r, where));
        return found ? { ...found } : null;
      }),
      findMany: vi.fn(async ({ where, take }: { where: Record<string, unknown>; take?: number }) =>
        [...rows.values()].filter((r) => matches(r, where)).slice(0, take ?? 50).map((r) => ({ ...r }))
      ),
      update: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const row = rows.get(where.id as string)!;
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const row of rows.values()) {
          if (!matches(row, where)) continue;
          for (const [key, value] of Object.entries(data)) {
            if (value && typeof value === "object" && !!(value as { increment?: number }).increment) {
              (row as unknown as Record<string, number>)[key] =
                ((row as unknown as Record<string, number>)[key] ?? 0) + (value as { increment: number }).increment;
            } else {
              (row as unknown as Record<string, unknown>)[key] = value;
            }
          }
          count += 1;
        }
        return { count };
      })
    }
  } as unknown as TaskDb;
  return { db, rows };
}

describe("task store", () => {
  it("creates a PENDING task with safe defaults", async () => {
    const { db } = fakeDb();
    const task = await createTask(db, {
      workspaceId: "ws-1", createdById: "u1", type: "infrastructure.noop", payload: { ok: true }
    });
    expect(task).toMatchObject({ status: "PENDING", attempts: 0, maxAttempts: 3, progress: 0 });
  });

  it("is idempotent for a duplicate (workspace, idempotencyKey)", async () => {
    const { db } = fakeDb();
    const first = await createTask(db, {
      workspaceId: "ws-1", createdById: "u1", type: "infrastructure.noop", payload: {}, idempotencyKey: "batch-42"
    });
    const second = await createTask(db, {
      workspaceId: "ws-1", createdById: "u1", type: "infrastructure.noop", payload: {}, idempotencyKey: "batch-42"
    });
    expect(second.id).toBe(first.id);
  });

  it("claims only eligible tasks and prevents duplicate execution", async () => {
    const now = new Date(1_000);
    const eligible = makeTask({ id: "a", runAfter: new Date(500) });
    const future = makeTask({ id: "b", runAfter: new Date(2_000) });
    const locked = makeTask({ id: "c", runAfter: new Date(100), lockedAt: new Date(900), status: "RUNNING" });
    const { db } = fakeDb([eligible, future, locked]);

    const claimed = await claimTask(db, { workerId: "w1", now, staleBefore: new Date(0) });
    expect(claimed?.id).toBe("a");
    expect(claimed).toMatchObject({ status: "RUNNING", attempts: 1, lockedBy: "w1" });
    expect(typeof claimed?.lockToken).toBe("string");
    expect(claimed?.lockToken?.length).toBeGreaterThan(10);
    expect(await claimTask(db, { workerId: "w2", now, staleBefore: new Date(0) })).toBeNull();
  });

  it("recovers stale RUNNING rows and releases only its own work", async () => {
    const stale = makeTask({ id: "stale", status: "RUNNING", lockedAt: new Date(100), lockedBy: "dead-worker" });
    const live = makeTask({ id: "live", status: "RUNNING", lockedAt: new Date(900), lockedBy: "w1" });
    const { db, rows } = fakeDb([stale, live]);

    const recovered = await requeueStaleTasks(db, new Date(500));
    expect(recovered).toEqual({ count: 1, exhausted: 0 });
    expect(rows.get("stale")?.status).toBe("PENDING");
    expect(rows.get("live")?.status).toBe("RUNNING");
    expect((await releaseWorkerTasks(db, "w1")).count).toBe(1);
    expect(rows.get("live")?.status).toBe("PENDING");
  });


  it("fences completion and failure to the worker that owns the current lease token", async () => {
    const claimed = makeTask({
      status: "RUNNING",
      attempts: 1,
      lockedBy: "w1",
      lockToken: "token-a",
      lockedAt: new Date(100),
      maxAttempts: 3
    });
    const { db, rows } = fakeDb([claimed]);
    // Simulate another worker recovering the stale task and claiming it.
    rows.set("t1", {
      ...claimed,
      lockedBy: "w2",
      lockToken: "token-b",
      attempts: 2,
      lockedAt: new Date(500)
    });
    expect(await completeTask(db, claimed, { stale: true })).toBe(false);
    expect(await failTask(db, claimed, new Error("stale failure"))).toBe(false);
    expect(await retryTask(db, { ...claimed, status: "FAILED" })).toBe(false);
    expect(await reportProgress(db, "t1", 99, "stale progress", { lockToken: "token-a", lockedBy: "w1" })).toEqual({ count: 0 });
    expect(rows.get("t1")).toMatchObject({
      status: "RUNNING",
      lockedBy: "w2",
      lockToken: "token-b",
      result: null,
      lastError: null,
      progress: 0
    });

    // The real owner can commit with its exact token.
    const owner = rows.get("t1")!;
    expect(await completeTask(db, owner, { ok: true })).toBe(true);
    expect(rows.get("t1")).toMatchObject({ status: "COMPLETED", result: { ok: true }, lockToken: null, lockedBy: null });
  });

  it("stops requeueing a poison task once stale attempts reach maxAttempts", async () => {
    const poison = makeTask({
      id: "poison",
      status: "RUNNING",
      attempts: 3,
      maxAttempts: 3,
      lockedAt: new Date(0),
      lockedBy: "crashed",
      lockToken: "token-dead"
    });
    const recoverable = makeTask({
      id: "recoverable",
      status: "RUNNING",
      attempts: 2,
      maxAttempts: 3,
      lockedAt: new Date(0),
      lockedBy: "crashed",
      lockToken: "token-dead-2"
    });
    const { db, rows } = fakeDb([poison, recoverable]);
    const result = await requeueStaleTasks(db, new Date(500), undefined, new Date(1_000));
    expect(result).toEqual({ count: 1, exhausted: 1 });
    expect(rows.get("poison")).toMatchObject({
      status: "FAILED",
      lockedAt: null,
      lockedBy: null,
      lockToken: null,
      finishedAt: new Date(1_000)
    });
    expect(rows.get("poison")?.lastError).toContain("3/3");
    expect(rows.get("poison")?.lastError).toContain("poison-task");
    expect(rows.get("recoverable")).toMatchObject({ status: "PENDING", lockedBy: null, lockToken: null });
  });

  it("applies the full retry lifecycle with backoff", async () => {
    const running = makeTask({ status: "RUNNING", attempts: 1 });
    const { db, rows } = fakeDb([running]);
    expect(await failTask(db, running, new Error("Bearer sk-secret12345"))).toBe(true);
    expect(rows.get("t1")?.lastError).not.toContain("sk-secret12345");
    expect(await retryTask(db, { ...running, status: "FAILED" }, new Date(1_000))).toBe(true);
    expect(rows.get("t1")?.status).toBe("PENDING");
    expect(rows.get("t1")!.runAfter.getTime()).toBe(2_000);
    expect(await completeTask(db, { ...running, status: "RUNNING" }, { ok: true })).toBe(false); // state moved on
  });

  it("cancels eligible tasks and rejects invalid transitions", async () => {
    const pending = makeTask({ status: "PENDING" });
    const { db, rows } = fakeDb([pending]);
    expect(await cancelTask(db, pending)).toBe(true);
    expect(rows.get("t1")?.status).toBe("CANCELLED");
    await expect(cancelTask(db, { ...pending, status: "COMPLETED" })).rejects.toThrow("Invalid task transition");
  });

  it("heartbeats only tasks owned by the worker", async () => {
    const mine = makeTask({ id: "a", status: "RUNNING", lockedBy: "w1", lockedAt: new Date(0) });
    const other = makeTask({ id: "b", status: "RUNNING", lockedBy: "w2", lockedAt: new Date(0) });
    const { db, rows } = fakeDb([mine, other]);
    expect((await heartbeatTasks(db, ["a", "b"], "w1", new Date(5_000))).count).toBe(1);
    expect(rows.get("a")!.lockedAt!.getTime()).toBe(5_000);
    expect(rows.get("b")!.lockedAt!.getTime()).toBe(0);
  });

  it("scopes reads to workspace and creator", async () => {
    const own = makeTask({ id: "a", createdById: "u1" });
    const other = makeTask({ id: "b", createdById: "u2", workspaceId: "ws-2" });
    const { db } = fakeDb([own, other]);
    expect(await getTask(db, "b", "ws-1")).toBeNull();
    expect((await listTasks(db, "ws-1", { createdById: "u1" })).map((t) => t.id)).toEqual(["a"]);
  });
});
