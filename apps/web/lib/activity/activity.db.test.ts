import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import {
  confirmActivity,
  createManualActivity,
  deleteActivity,
  getActivity,
  getActiveActivity,
  listAssignedTasks,
  mergeActivities,
  pauseActivity,
  resumeActivity,
  restoreActivity,
  reopenActivity,
  splitActivity,
  startActivity,
  stopActivity
} from "./service";
import { getActivityReport } from "./reports";

/**
 * M8 — real-PostgreSQL rehearsal for the Research Work Journal.
 *
 * Skipped unless M8_TEST_DATABASE_URL points at a disposable database whose
 * name contains "test". The command must also set DATABASE_URL to the same
 * disposable database, because the service uses the canonical singleton client.
 *
 *   DATABASE_URL=.../m8_e2e_test M8_TEST_DATABASE_URL=.../m8_e2e_test \
 *   pnpm --filter @paper-viewer/web exec vitest run lib/activity/activity.db.test.ts
 */
const databaseUrl = process.env.M8_TEST_DATABASE_URL;

if (databaseUrl) {
  const name = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test/i.test(name)) {
    throw new Error(`Refusing to run M8 tests against "${name}".`);
  }
  if (process.env.DATABASE_URL !== databaseUrl) {
    throw new Error("DATABASE_URL must point at the same disposable M8 test database.");
  }
}

const describeDb = databaseUrl ? describe.sequential : describe.skip;
const run = `m8-${Date.now().toString(36)}`;

const passwordHash = bcrypt.hashSync("m8-password", 4);

let userA: string;
let userB: string;
let wsA: string;
let wsB: string;
let projectA: string;
let taskA: string;
let projectB: string;

const actorA = { id: "", name: "Alice", email: `m8-a-${run}@example.com` };
const actorB = { id: "", name: "Bob", email: `m8-b-${run}@example.com` };

async function setResumedAt(sessionId: string, secondsAgo: number) {
  await prisma.activitySession.update({
    where: { id: sessionId },
    data: { resumedAt: new Date(Date.now() - secondsAgo * 1000) }
  });
}

beforeAll(async () => {
  if (!databaseUrl) return;
  const a = await prisma.user.create({
    data: {
      email: actorA.email,
      name: actorA.name,
      passwordHash,
      memberships: { create: { role: "owner", workspace: { create: { name: `M8 A ${run}` } } } }
    },
    include: { memberships: true }
  });
  userA = a.id;
  actorA.id = a.id;
  wsA = a.memberships[0]!.workspaceId;

  const b = await prisma.user.create({
    data: {
      email: actorB.email,
      name: actorB.name,
      passwordHash,
      memberships: { create: { role: "owner", workspace: { create: { name: `M8 B ${run}` } } } }
    },
    include: { memberships: true }
  });
  userB = b.id;
  actorB.id = b.id;
  wsB = b.memberships[0]!.workspaceId;

  const project = await prisma.project.create({
    data: { workspaceId: wsA, name: `M8 Project ${run}`, createdById: userA }
  });
  projectA = project.id;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId: wsA,
      projectId: projectA,
      title: `M8 Task ${run}`,
      createdById: userA,
      createdByNameSnapshot: "Alice"
    }
  });
  taskA = task.id;
  await prisma.taskAssignment.create({
    data: {
      workspaceId: wsA,
      taskId: taskA,
      assigneeId: userA,
      assigneeNameSnapshot: "Alice",
      assignedById: userA,
      assignedByNameSnapshot: "Alice"
    }
  });
  const projectBRow = await prisma.project.create({
    data: { workspaceId: wsB, name: `M8 Other Project ${run}`, createdById: userB }
  });
  projectB = projectBRow.id;
});

afterAll(async () => {
  if (!databaseUrl) return;
  await prisma.workspace.delete({ where: { id: wsA } }).catch(() => undefined);
  await prisma.workspace.delete({ where: { id: wsB } }).catch(() => undefined);
  await prisma.user.delete({ where: { id: userA } }).catch(() => undefined);
  await prisma.user.delete({ where: { id: userB } }).catch(() => undefined);
  await prisma.$disconnect();
});

describeDb("M8 real PostgreSQL activity journal", () => {
  it("starts one persistent timer and rejects a second", async () => {
    const started = await startActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        description: "Reading paper",
        projectId: projectA,
        taskId: taskA,
        timezone: "Asia/Shanghai"
      }
    });
    expect(started.state).toBe("RUNNING");
    expect(started.source).toBe("TIMER");
    expect(started.reviewStatus).toBe("PENDING_REVIEW");
    expect(started.project?.id).toBe(projectA);
    expect(started.task?.id).toBe(taskA);
    expect(started.timezone).toBe("Asia/Shanghai");

    const active = await getActiveActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner"
    });
    expect(active.session?.id).toBe(started.id);

    await expect(
      startActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: { description: "Second timer" }
      })
    ).rejects.toMatchObject({ code: "TIMER_ALREADY_RUNNING" });
  });

  it("banks paused time and resumes without double counting", async () => {
    const active = await getActiveActivity({ workspaceId: wsA, viewer: actorA, role: "owner" });
    expect(active.session).not.toBeNull();
    await setResumedAt(active.session!.id, 10);

    const paused = await pauseActivity({ workspaceId: wsA, actor: actorA, role: "owner" });
    expect(paused.state).toBe("PAUSED");
    expect(paused.accumulatedSeconds).toBeGreaterThanOrEqual(9);

    const resumed = await resumeActivity({ workspaceId: wsA, actor: actorA, role: "owner" });
    expect(resumed.state).toBe("RUNNING");
    expect(resumed.accumulatedSeconds).toBe(paused.accumulatedSeconds);

    await setResumedAt(resumed.id, 5);
    const stopped = await stopActivity({ workspaceId: wsA, actor: actorA, role: "owner" });
    expect(stopped.state).toBe("COMPLETED");
    expect(stopped.accumulatedSeconds).toBeGreaterThanOrEqual(
      paused.accumulatedSeconds + 4
    );
    expect(stopped.reviewStatus).toBe("PENDING_REVIEW");
  });

  it("rejects a sequential duplicate stop without creating a second record", async () => {
    const before = await prisma.activitySession.count({ where: { workspaceId: wsA } });
    await expect(
      stopActivity({ workspaceId: wsA, actor: actorA, role: "owner" })
    ).rejects.toMatchObject({ code: "TIMER_NOT_RUNNING" });
    const after = await prisma.activitySession.count({ where: { workspaceId: wsA } });
    expect(after).toBe(before);
  });

  it("serialises concurrent start requests to one active timer", async () => {
    const results = await Promise.allSettled([
      startActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: { description: "Concurrent A" }
      }),
      startActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: { description: "Concurrent B" }
      })
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const open = await prisma.activitySession.count({
      where: { workspaceId: wsA, actorKey: `human:${actorA.id}`, endedAt: null, deletedAt: null }
    });
    expect(open).toBe(1);
    await stopActivity({ workspaceId: wsA, actor: actorA, role: "owner" });
  });

  it("creates manual entries, validates overlap, and confirms them by default", async () => {
    const start = new Date("2026-12-01T09:00:00Z");
    const entry = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "range",
        startedAt: start,
        endedAt: new Date("2026-12-01T10:00:00Z"),
        description: "Literature review",
        projectId: projectA,
        taskId: taskA
      }
    });
    expect(entry.source).toBe("MANUAL");
    expect(entry.reviewStatus).toBe("CONFIRMED");
    expect(entry.durationSeconds).toBe(3600);

    await expect(
      createManualActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: {
          mode: "range",
          startedAt: new Date("2026-12-01T09:30:00Z"),
          endedAt: new Date("2026-12-01T10:30:00Z")
        }
      })
    ).rejects.toMatchObject({ code: "SESSION_OVERLAP" });

    const durationEntry = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "duration",
        startedAt: new Date("2026-12-02T09:00:00Z"),
        durationSeconds: 1800,
        description: "Manual duration"
      }
    });
    expect(durationEntry.durationSeconds).toBe(1800);
  });

  it("rejects cross-workspace project and task references", async () => {
    await expect(
      createManualActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: {
          mode: "duration",
          startedAt: new Date("2026-12-03T09:00:00Z"),
          durationSeconds: 600,
          projectId: projectB
        }
      })
    ).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND" });
  });

  it("confirms and reopens a tracked session", async () => {
    const sessions = await prisma.activitySession.findMany({
      where: { workspaceId: wsA, reviewStatus: "PENDING_REVIEW", deletedAt: null },
      orderBy: { startedAt: "desc" },
      take: 1
    });
    const session = sessions[0]!;
    const confirmed = await confirmActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      sessionId: session.id
    });
    expect(confirmed.reviewStatus).toBe("CONFIRMED");
    const reopened = await reopenActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      sessionId: session.id
    });
    expect(reopened.reviewStatus).toBe("PENDING_REVIEW");
  });

  it("splits and then merges adjacent sessions", async () => {
    const start = new Date("2026-12-04T09:00:00Z");
    const entry = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "range",
        startedAt: start,
        endedAt: new Date("2026-12-04T10:00:00Z"),
        description: "Splittable"
      }
    });
    const split = await splitActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      sessionId: entry.id,
      splitAt: new Date("2026-12-04T09:30:00Z")
    });
    expect(split.original.durationSeconds).toBe(1800);
    expect(split.created.durationSeconds).toBe(1800);
    expect(split.original.endedAt).toBe(split.created.startedAt);

    const merged = await mergeActivities({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      primaryId: split.original.id,
      otherId: split.created.id
    });
    expect(merged.durationSeconds).toBe(3600);
    expect(merged.state).toBe("COMPLETED");
    const softDeleted = await prisma.activitySession.findUnique({
      where: { id: split.created.id },
      select: { deletedAt: true }
    });
    expect(softDeleted?.deletedAt).not.toBeNull();
  });

  it("lists assigned tasks with the caller's recorded time", async () => {
    const tasks = await listAssignedTasks({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner"
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.task.id).toBe(taskA);
    expect(tasks[0]!.project?.id).toBe(projectA);
    expect(tasks[0]!.mySeconds).toBeGreaterThanOrEqual(3600);
  });

  it("aggregates recorded, confirmed and pending time", async () => {
    const report = await getActivityReport({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      scope: "personal",
      preset: "custom",
      fromKey: "2026-12-01",
      toKey: "2026-12-05",
      timezone: "UTC"
    });
    expect(report.totals.recordedSeconds).toBeGreaterThan(0);
    expect(report.totals.confirmedSeconds).toBeGreaterThanOrEqual(3600);
    expect(
      report.totals.confirmedSeconds + report.totals.pendingSeconds
    ).toBe(report.totals.recordedSeconds);
    expect(report.byTask.some((row) => row.key === taskA)).toBe(true);
  });

  it("does not let a member filter a project report by another member", async () => {
    const member = await prisma.user.create({
      data: {
        email: `m8-member-${run}@example.com`,
        name: "M8 Member",
        passwordHash,
        memberships: { create: { workspaceId: wsA, role: "member" } }
      }
    });
    try {
      await expect(
        getActivityReport({
          workspaceId: wsA,
          viewer: { id: member.id },
          role: "member",
          scope: "project",
          preset: "custom",
          fromKey: "2026-12-01",
          toKey: "2026-12-05",
          timezone: "UTC",
          filters: { projectId: projectA, userId: userA }
        })
      ).rejects.toMatchObject({ code: "INVALID_INPUT", status: 403 });

      // The member may still read the team project totals unfiltered, and may
      // explicitly filter to their own (currently empty) member row.
      const own = await getActivityReport({
        workspaceId: wsA,
        viewer: { id: member.id },
        role: "member",
        scope: "project",
        preset: "custom",
        fromKey: "2026-12-01",
        toKey: "2026-12-05",
        timezone: "UTC",
        filters: { projectId: projectA, userId: member.id }
      });
      expect(own.totals.recordedSeconds).toBe(0);
    } finally {
      await prisma.user.delete({ where: { id: member.id } }).catch(() => undefined);
    }
  });

  it("isolates another Workspace from a session", async () => {
    const session = await prisma.activitySession.findFirst({
      where: { workspaceId: wsA },
      select: { id: true }
    });
    await expect(
      getActivity({
        workspaceId: wsB,
        viewer: actorB,
        role: "owner",
        sessionId: session!.id
      })
    ).rejects.toMatchObject({ code: "SESSION_NOT_FOUND" });
  });

  it("preserves the historical project when a task moves, and derives the new one", async () => {
    const movedProject = await prisma.project.create({
      data: { workspaceId: wsA, name: `M8 Moved ${run}`, createdById: userA }
    });
    const historical = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "duration",
        startedAt: new Date("2026-12-08T09:00:00Z"),
        durationSeconds: 1800,
        description: "Before the move",
        taskId: taskA
      }
    });
    expect(historical.project?.id).toBe(projectA);

    await prisma.researchTask.update({
      where: { id: taskA },
      data: { projectId: movedProject.id }
    });
    const preserved = await prisma.activitySession.findUnique({
      where: { id: historical.id },
      select: { projectId: true }
    });
    expect(preserved?.projectId).toBe(projectA);

    const afterMove = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "duration",
        startedAt: new Date("2026-12-09T09:00:00Z"),
        durationSeconds: 600,
        description: "After the move",
        taskId: taskA
      }
    });
    expect(afterMove.project?.id).toBe(movedProject.id);

    await prisma.researchTask.update({
      where: { id: taskA },
      data: { projectId: projectA }
    });
  });

  it("rejects new activity against an archived project", async () => {
    const archived = await prisma.project.create({
      data: {
        workspaceId: wsA,
        name: `M8 Archived ${run}`,
        archived: true,
        createdById: userA
      }
    });
    await expect(
      createManualActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: {
          mode: "duration",
          startedAt: new Date("2026-12-10T09:00:00Z"),
          durationSeconds: 600,
          projectId: archived.id
        }
      })
    ).rejects.toMatchObject({ code: "PROJECT_ARCHIVED" });
  });

  it("keeps history when an assignment is removed", async () => {
    const before = await prisma.activitySession.count({
      where: { workspaceId: wsA, taskId: taskA, deletedAt: null }
    });
    expect(before).toBeGreaterThan(0);
    await prisma.taskAssignment.updateMany({
      where: { workspaceId: wsA, taskId: taskA, removedAt: null },
      data: { removedAt: new Date() }
    });
    const after = await prisma.activitySession.count({
      where: { workspaceId: wsA, taskId: taskA, deletedAt: null }
    });
    expect(after).toBe(before);
    const assigned = await listAssignedTasks({ workspaceId: wsA, viewer: actorA, role: "owner" });
    expect(assigned).toHaveLength(0);
  });

  it("preserves historical sessions when a task is archived, but rejects new time", async () => {
    await prisma.researchTask.update({
      where: { id: taskA },
      data: { archivedAt: new Date() }
    });
    const historical = await prisma.activitySession.count({
      where: { workspaceId: wsA, taskId: taskA }
    });
    expect(historical).toBeGreaterThan(0);
    await expect(
      createManualActivity({
        workspaceId: wsA,
        actor: actorA,
        role: "owner",
        input: {
          mode: "duration",
          startedAt: new Date("2026-12-06T09:00:00Z"),
          durationSeconds: 600,
          taskId: taskA
        }
      })
    ).rejects.toMatchObject({ code: "TASK_ARCHIVED" });
  });

  it("soft-deletes and restores an authorized entry", async () => {
    const entry = await createManualActivity({
      workspaceId: wsA,
      actor: actorA,
      role: "owner",
      input: {
        mode: "duration",
        startedAt: new Date("2026-12-07T09:00:00Z"),
        durationSeconds: 900,
        description: "To delete"
      }
    });
    await deleteActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      sessionId: entry.id
    });
    const deleted = await prisma.activitySession.findUnique({
      where: { id: entry.id },
      select: { deletedAt: true }
    });
    expect(deleted?.deletedAt).not.toBeNull();
    const restored = await restoreActivity({
      workspaceId: wsA,
      viewer: actorA,
      role: "owner",
      sessionId: entry.id
    });
    expect(restored.deletedAt).toBeNull();
  });
});
