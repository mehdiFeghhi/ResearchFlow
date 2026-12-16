/** Test-only in-memory Prisma-like delegate for the background task store. */
import { vi } from "vitest";
import type { BackgroundTask } from "@prisma/client";
import type { TaskDb } from "./store";
import type { WorkspaceAuthorizationCheck } from "./worker";

/** Permissive validator for unit tests that are not about authorization. */
export const allowAllWorkspaces: WorkspaceAuthorizationCheck = async () => ({ ok: true });

export function makeTask(overrides: Partial<BackgroundTask> = {}): BackgroundTask {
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

export function fakeDb(initial: BackgroundTask[] = []) {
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
    },
    activity: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `a${rows.size + 1}`, ...data };
        return row;
      }),
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        [...rows.values()].filter((r) => matches(r as unknown as BackgroundTask, where))
      )
    }
  } as unknown as TaskDb & import("./activities").ActivityDb;
  return { db, rows };
}
