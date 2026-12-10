import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACTIVITY_CATEGORIES,
  MAX_MANUAL_ENTRY_SECONDS,
  activityState,
  bankRunningSegment,
  canConfirmActivity,
  canDeleteActivity,
  canEditActivity,
  canMergeActivity,
  canSplitActivity,
  canViewAllActivity,
  canViewWorkspaceActivityReport,
  computeElapsedSeconds,
  contextKey,
  decideIdleAction,
  formatClock,
  formatDuration,
  humanActorKey,
  initialReviewStatus,
  intervalsOverlap,
  isHumanActor,
  isValidTimeZone,
  localDateKey,
  localDateRangeToUtc,
  resolveDateRange,
  resolveRouteContext,
  resolveTimeZone,
  validateManualEntry,
  validateMerge,
  validateSplit,
  zonedDateTimeToUtc
} from "../src/activity-tracking";

const at = (iso: string) => new Date(iso);

describe("M8 timer arithmetic", () => {
  it("derives RUNNING, PAUSED and COMPLETED state", () => {
    expect(activityState({ endedAt: null, pausedAt: null })).toBe("RUNNING");
    expect(activityState({ endedAt: null, pausedAt: at("2026-12-11T10:00:00Z") })).toBe(
      "PAUSED"
    );
    expect(activityState({ endedAt: at("2026-12-11T11:00:00Z"), pausedAt: null })).toBe(
      "COMPLETED"
    );
  });

  it("adds the current segment only while running", () => {
    const now = at("2026-12-11T10:05:30Z");
    expect(
      computeElapsedSeconds(
        {
          startedAt: at("2026-12-11T10:00:00Z"),
          endedAt: null,
          pausedAt: null,
          resumedAt: at("2026-12-11T10:00:00Z"),
          accumulatedSeconds: 0
        },
        now
      )
    ).toBe(330);
    expect(
      computeElapsedSeconds(
        {
          startedAt: at("2026-12-11T10:00:00Z"),
          endedAt: null,
          pausedAt: at("2026-12-11T10:02:00Z"),
          resumedAt: null,
          accumulatedSeconds: 120
        },
        now
      )
    ).toBe(120);
  });

  it("banks each running segment exactly once", () => {
    const banked = bankRunningSegment(
      { accumulatedSeconds: 0, pausedAt: null, resumedAt: at("2026-12-11T10:00:00Z") },
      at("2026-12-11T10:10:00Z")
    );
    expect(banked).toBe(600);
    const afterResume = bankRunningSegment(
      { accumulatedSeconds: banked, pausedAt: null, resumedAt: at("2026-12-11T10:20:00Z") },
      at("2026-12-11T10:25:00Z")
    );
    expect(afterResume).toBe(900);
  });

  it("never returns a negative duration", () => {
    expect(
      computeElapsedSeconds(
        {
          startedAt: at("2026-12-11T10:00:00Z"),
          endedAt: null,
          pausedAt: null,
          resumedAt: at("2026-12-11T11:00:00Z"),
          accumulatedSeconds: 0
        },
        at("2026-12-11T10:30:00Z")
      )
    ).toBe(0);
  });
});

describe("M8 manual validation", () => {
  it("requires an ordered, positive duration", () => {
    expect(
      validateManualEntry(at("2026-12-11T10:00:00Z"), at("2026-12-11T10:00:00Z"))
    ).toEqual({ ok: false, code: "TIME_ORDER" });
    expect(
      validateManualEntry(at("2026-12-11T10:00:00Z"), at("2026-12-11T10:00:00.500Z"))
    ).toEqual({ ok: false, code: "DURATION_TOO_SHORT" });
    expect(
      validateManualEntry(at("2026-12-11T10:00:00Z"), at("2026-12-11T11:30:00Z"))
    ).toEqual({ ok: true, seconds: 5400 });
  });

  it("rejects more than 24 hours", () => {
    expect(
      validateManualEntry(
        at("2026-12-11T00:00:00Z"),
        new Date(at("2026-12-11T00:00:00Z").getTime() + (MAX_MANUAL_ENTRY_SECONDS + 1) * 1000)
      )
    ).toEqual({ ok: false, code: "DURATION_TOO_LONG" });
  });

  it("uses half-open overlap semantics", () => {
    expect(intervalsOverlap({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(false);
    expect(intervalsOverlap({ start: 0, end: 10 }, { start: 9, end: 20 })).toBe(true);
  });
});

describe("M8 review policy", () => {
  it("starts manual entries confirmed and tracked entries pending review", () => {
    expect(initialReviewStatus("MANUAL")).toBe("CONFIRMED");
    expect(initialReviewStatus("TIMER")).toBe("PENDING_REVIEW");
    expect(initialReviewStatus("CONTEXT_ASSISTED")).toBe("PENDING_REVIEW");
  });

  it("lets owners confirm their own records and admins review the workspace", () => {
    expect(canConfirmActivity("member", true)).toBe(true);
    expect(canConfirmActivity("member", false)).toBe(false);
    expect(canConfirmActivity("admin", false)).toBe(true);
    expect(canConfirmActivity(null, true)).toBe(false);
  });

  it("keeps workspace-wide views to OWNER/ADMIN", () => {
    expect(canViewAllActivity("member")).toBe(false);
    expect(canViewAllActivity("admin")).toBe(true);
    expect(canViewWorkspaceActivityReport("member")).toBe(false);
    expect(canEditActivity("member", true)).toBe(true);
    expect(canDeleteActivity("owner", false)).toBe(true);
    expect(canSplitActivity("member", true)).toBe(true);
    expect(canMergeActivity("member", true)).toBe(true);
  });
});

describe("M8 timezone handling", () => {
  it("validates IANA names", () => {
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Asia/Shanghai")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });

  it("falls back to the user default and then UTC", () => {
    expect(resolveTimeZone("Asia/Shanghai", "Europe/Berlin")).toBe("Asia/Shanghai");
    expect(resolveTimeZone("nope", "Europe/Berlin")).toBe("Europe/Berlin");
    expect(resolveTimeZone(null, null)).toBe("UTC");
  });

  it("converts local midnight to the correct UTC instant", () => {
    expect(zonedDateTimeToUtc("2026-12-11", "Asia/Shanghai").toISOString()).toBe(
      "2026-12-10T16:00:00.000Z"
    );
    expect(zonedDateTimeToUtc("2026-12-11", "America/New_York").toISOString()).toBe(
      "2026-12-11T05:00:00.000Z"
    );
  });

  it("handles DST spring-forward and fall-back days", () => {
    const springFrom = zonedDateTimeToUtc("2026-03-08", "America/New_York");
    const springTo = zonedDateTimeToUtc("2026-03-09", "America/New_York");
    expect(springTo.getTime() - springFrom.getTime()).toBe(23 * 60 * 60 * 1000);

    const fallFrom = zonedDateTimeToUtc("2026-11-01", "America/New_York");
    const fallTo = zonedDateTimeToUtc("2026-11-02", "America/New_York");
    expect(fallTo.getTime() - fallFrom.getTime()).toBe(25 * 60 * 60 * 1000);
  });

  it("resolves presets against the local date", () => {
    const now = at("2026-12-11T02:00:00Z");
    const today = resolveDateRange("today", "America/New_York", now);
    expect(today.fromKey).toBe("2026-12-10");
    const week = resolveDateRange("this_week", "UTC", at("2026-12-11T12:00:00Z"));
    expect(week.fromKey).toBe("2026-12-07");
    expect(week.toKey).toBe("2026-12-13");
  });

  it("reports the local calendar date of an instant", () => {
    expect(localDateKey(at("2026-12-11T02:00:00Z"), "America/New_York")).toBe("2026-12-10");
    expect(localDateKey(at("2026-12-11T02:00:00Z"), "Asia/Shanghai")).toBe("2026-12-11");
  });

  it("builds an inclusive local range with an exclusive upper bound", () => {
    const range = localDateRangeToUtc("2026-12-01", "2026-12-03", "UTC");
    expect(range.from.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(range.toExclusive.toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });
});

describe("M8 context resolver", () => {
  it("resolves a project route", () => {
    expect(
      resolveRouteContext({ pathname: "/w/ws-1/projects/proj-1" })
    ).toMatchObject({ contextType: "PROJECT", contextId: "proj-1", source: "EXPLICIT" });
  });

  it("resolves a task from the task query and does not invent one from a paper", () => {
    expect(
      resolveRouteContext({ pathname: "/w/ws-1/work/tasks", search: "?task=task-1" })
    ).toMatchObject({ contextType: "TASK", contextId: "task-1" });
    expect(resolveRouteContext({ pathname: "/papers/paper-1" })).toMatchObject({
      contextType: "PAPER",
      contextId: "paper-1"
    });
  });

  it("falls back to workspace context on generic routes", () => {
    expect(
      resolveRouteContext({ pathname: "/today", workspaceId: "ws-1" })
    ).toMatchObject({ contextType: "WORKSPACE", contextId: "ws-1", source: "INFERRED" });
    expect(resolveRouteContext({ pathname: "/login" })).toBeNull();
  });

  it("builds a stable context key", () => {
    expect(contextKey("TASK", "t1")).toBe("TASK:t1");
  });
});

describe("M8 idle policy", () => {
  it("does nothing while the timer is stopped or the policy is off", () => {
    expect(
      decideIdleAction({
        idleSeconds: 3600,
        thresholdSeconds: 900,
        graceSeconds: 60,
        action: "PAUSE",
        timerRunning: false
      })
    ).toBe("NONE");
    expect(
      decideIdleAction({
        idleSeconds: 3600,
        thresholdSeconds: 900,
        graceSeconds: 60,
        action: "OFF",
        timerRunning: true
      })
    ).toBe("NONE");
  });

  it("asks during the grace period and pauses after it", () => {
    expect(
      decideIdleAction({
        idleSeconds: 1000,
        thresholdSeconds: 900,
        graceSeconds: 60,
        action: "ASK",
        timerRunning: true
      })
    ).toBe("ASK");
    expect(
      decideIdleAction({
        idleSeconds: 1000,
        thresholdSeconds: 900,
        graceSeconds: 60,
        action: "PAUSE",
        timerRunning: true
      })
    ).toBe("PAUSE");
    expect(
      decideIdleAction({
        idleSeconds: 300,
        thresholdSeconds: 900,
        graceSeconds: 60,
        action: "PAUSE",
        timerRunning: true
      })
    ).toBe("NONE");
  });
});

describe("M8 split and merge", () => {
  const base = {
    userId: "u1",
    projectId: "p1",
    taskId: "t1",
    categoryId: "c1",
    source: "TIMER" as const,
    deletedAt: null
  };

  it("splits a completed session into two positive parts", () => {
    expect(
      validateSplit(
        at("2026-12-11T10:00:00Z"),
        at("2026-12-11T11:00:00Z"),
        at("2026-12-11T10:30:00Z")
      )
    ).toEqual({ ok: true, firstSeconds: 1800, secondSeconds: 1800 });
    expect(
      validateSplit(
        at("2026-12-11T10:00:00Z"),
        at("2026-12-11T11:00:00Z"),
        at("2026-12-11T09:59:00Z")
      )
    ).toEqual({ ok: false, code: "OUT_OF_RANGE" });
  });

  it("merges only adjacent, compatible sessions", () => {
    const first = {
      ...base,
      id: "a",
      startedAt: at("2026-12-11T10:00:00Z"),
      endedAt: at("2026-12-11T10:30:00Z")
    };
    const second = {
      ...base,
      id: "b",
      startedAt: at("2026-12-11T10:30:00Z"),
      endedAt: at("2026-12-11T11:00:00Z")
    };
    expect(validateMerge(first, second)).toMatchObject({ ok: true });
    expect(
      validateMerge(first, {
        ...second,
        startedAt: at("2026-12-11T10:31:00Z"),
        endedAt: at("2026-12-11T11:01:00Z")
      })
    ).toEqual({ ok: false, code: "NOT_ADJACENT" });
    expect(
      validateMerge(first, { ...second, taskId: "t2" })
    ).toEqual({ ok: false, code: "DIFFERENT_TASK" });
  });
});

describe("M8 formatting and actors", () => {
  it("formats durations and the live clock", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(65)).toBe("1m 05s");
    expect(formatDuration(3665)).toBe("1h 01m");
    expect(formatClock(3665)).toBe("01:01:05");
  });

  it("recognises only HUMAN actors and builds the canonical actor key", () => {
    expect(isHumanActor("HUMAN")).toBe(true);
    expect(isHumanActor("AGENT")).toBe(false);
    expect(humanActorKey("user-1")).toBe("human:user-1");
  });

  it("seeds the documented default categories", () => {
    expect(DEFAULT_ACTIVITY_CATEGORIES.map((c) => c.name)).toContain("Reading");
    expect(DEFAULT_ACTIVITY_CATEGORIES.map((c) => c.name)).toContain("Writing");
    expect(new Set(DEFAULT_ACTIVITY_CATEGORIES.map((c) => c.name)).size).toBe(
      DEFAULT_ACTIVITY_CATEGORIES.length
    );
  });
});
