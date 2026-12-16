import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  claimTask,
  completeTask,
  createTask,
  failTask,
  requeueStaleTasks,
  type TaskDb
} from "./store";

const databaseUrl = process.env.BACKGROUND_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

describeDb("background task store PostgreSQL fencing", () => {
  let prisma: PrismaClient;
  let db: TaskDb;
  const run = randomUUID().slice(0, 8);
  let userId = "";
  let workspaceId = "";

  beforeAll(async () => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
    db = prisma as unknown as TaskDb;
    const user = await prisma.user.create({
      data: { email: `m1-worker-${run}@example.test`, passwordHash: "test" }
    });
    userId = user.id;
    const workspace = await prisma.workspace.create({
      data: { name: `M1 Worker ${run}`, createdById: user.id }
    });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (workspaceId) {
      await prisma.backgroundTask.deleteMany({ where: { workspaceId } }).catch(() => undefined);
      await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    }
    await prisma?.$disconnect();
  });

  it("allows only one of two concurrent workers to claim a task", async () => {
    const type = `test.fencing.claim.${run}`;
    await createTask(db, {
      workspaceId,
      createdById: userId,
      type,
      payload: { o: 1 },
      maxAttempts: 2
    });
    const now = new Date();
    const [a, b] = await Promise.all([
      claimTask(db, { workerId: `w-a-${run}`, now, staleBefore: new Date(0), types: [type] }),
      claimTask(db, { workerId: `w-b-${run}`, now, staleBefore: new Date(0), types: [type] })
    ]);
    const claimed = [a, b].filter((task): task is NonNullable<typeof task> => task !== null);
    expect(claimed).toHaveLength(1);
    expect(typeof claimed[0]?.lockToken).toBe("string");

    const row = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: claimed[0]!.id } });
    expect(row.status).toBe("RUNNING");
    expect(row.lockedBy).toBe(claimed[0]!.lockedBy);
    expect(row.lockToken).toBe(claimed[0]!.lockToken);
  });

  it("rejects stale-token completion and failure after a new owner claims the row", async () => {
    const type = `test.fencing.stale.${run}`;
    const task = await createTask(db, {
      workspaceId,
      createdById: userId,
      type,
      payload: {},
      maxAttempts: 2
    });
    const claimed = await claimTask(db, {
      workerId: `w-old-${run}`,
      now: new Date(),
      staleBefore: new Date(0),
      types: [type]
    });
    expect(claimed?.id).toBe(task.id);
    // A different worker recovers and claims the same row: fresh token/owner.
    await prisma.backgroundTask.update({
      where: { id: task.id },
      data: {
        status: "PENDING",
        lockedAt: null,
        lockedBy: null,
        lockToken: null,
        attempts: 1
      }
    });
    const newOwner = await claimTask(db, {
      workerId: `w-new-${run}`,
      now: new Date(),
      staleBefore: new Date(0),
      types: [type]
    });
    expect(newOwner?.id).toBe(task.id);
    expect(newOwner?.lockToken).not.toBe(claimed?.lockToken);

    expect(await completeTask(db, claimed!, { stale: true })).toBe(false);
    expect(await failTask(db, claimed!, new Error("stale worker failure"))).toBe(false);

    const row = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(row.status).toBe("RUNNING");
    expect(row.lockedBy).toBe(newOwner?.lockedBy);
    expect(row.lockToken).toBe(newOwner?.lockToken);
    expect(row.result).toBeNull();
    expect(row.lastError).toBeNull();

    expect(await completeTask(db, newOwner!, { ok: true })).toBe(true);
    const done = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(done.status).toBe("COMPLETED");
    expect(done.result).toEqual({ ok: true });
    expect(done.lockToken).toBeNull();
  });

  it("terminates a stale poison task at maxAttempts instead of requeueing forever", async () => {
    const type = `test.fencing.poison.${run}`;
    const owner = `dead-${run}`;
    const task = await createTask(db, {
      workspaceId,
      createdById: userId,
      type,
      payload: {},
      maxAttempts: 3
    });
    await prisma.backgroundTask.update({
      where: { id: task.id },
      data: {
        status: "RUNNING",
        attempts: 3,
        lockedAt: new Date(0),
        lockedBy: owner,
        lockToken: "dead-token"
      }
    });
    const result = await requeueStaleTasks(db, new Date(1_000), owner, new Date(2_000));
    expect(result).toEqual({ count: 0, exhausted: 1 });
    const row = await prisma.backgroundTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(row.status).toBe("FAILED");
    expect(row.lockedBy).toBeNull();
    expect(row.lockToken).toBeNull();
    expect(row.lastError).toContain("poison-task");
  });
});
