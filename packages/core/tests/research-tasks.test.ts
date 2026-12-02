import { describe, expect, it } from "vitest";
import {
  RESEARCH_TASK_PRIORITIES,
  RESEARCH_TASK_STATUSES,
  TASK_DELIVERABLE_KINDS,
  TASK_DELIVERABLE_SUMMARY_LIMIT,
  TASK_DEPENDENCY_SUMMARY_LIMIT,
  canArchiveResearchTask,
  canCreateResearchTask,
  canEditResearchTask,
  canManageTaskDependencies,
  canReadResearchTasks,
  canSubmitTaskDeliverable,
  canTransitionResearchTask,
  canTransitionResearchTaskAsActor,
  canWithdrawTaskDeliverable,
  isResearchTaskActiveStatus,
  isResearchTaskOverdue,
  isTaskDependencySelf,
  isTerminalResearchTaskStatus,
  researchTaskTransitionsFrom
} from "../src/research-tasks";

describe("P4-T01 ResearchTask state machine", () => {
  it("keeps the approved initial status and priority vocabulary", () => {
    expect(RESEARCH_TASK_STATUSES).toEqual([
      "TODO",
      "IN_PROGRESS",
      "BLOCKED",
      "DONE",
      "CANCELLED"
    ]);
    expect(RESEARCH_TASK_PRIORITIES).toEqual(["LOW", "MEDIUM", "HIGH", "URGENT"]);
  });

  it("allows only explicit human transitions", () => {
    expect(canTransitionResearchTask("TODO", "IN_PROGRESS")).toBe(true);
    expect(canTransitionResearchTask("TODO", "BLOCKED")).toBe(true);
    expect(canTransitionResearchTask("TODO", "DONE")).toBe(false);
    expect(canTransitionResearchTask("IN_PROGRESS", "DONE")).toBe(true);
    expect(canTransitionResearchTask("BLOCKED", "TODO")).toBe(true);
    expect(canTransitionResearchTask("BLOCKED", "DONE")).toBe(false);
    expect(canTransitionResearchTask("DONE", "IN_PROGRESS")).toBe(false);
    expect(canTransitionResearchTask("CANCELLED", "TODO")).toBe(false);
  });

  it("treats DONE and CANCELLED as terminal and exposes no invented review state", () => {
    expect(isTerminalResearchTaskStatus("DONE")).toBe(true);
    expect(isTerminalResearchTaskStatus("CANCELLED")).toBe(true);
    expect(isTerminalResearchTaskStatus("TODO")).toBe(false);
    expect(researchTaskTransitionsFrom("TODO")).toEqual(["IN_PROGRESS", "BLOCKED", "CANCELLED"]);
    expect(researchTaskTransitionsFrom("IN_PROGRESS")).not.toContain("TODO");
    expect(RESEARCH_TASK_STATUSES).not.toContain("IN_REVIEW");
  });

  it("defines active work as TODO/IN_PROGRESS/BLOCKED, never DONE/CANCELLED", () => {
    expect(RESEARCH_TASK_STATUSES.filter(isResearchTaskActiveStatus)).toEqual([
      "TODO",
      "IN_PROGRESS",
      "BLOCKED"
    ]);
    expect(isResearchTaskActiveStatus("DONE")).toBe(false);
    expect(isResearchTaskActiveStatus("CANCELLED")).toBe(false);
  });
});

describe("P4-T08 ResearchTask overdue semantics", () => {
  const due = "2026-12-31T23:59:59.000Z";

  it("does not treat a task as overdue before the end of its UTC due day", () => {
    expect(
      isResearchTaskOverdue("TODO", due, new Date("2026-12-31T00:00:00.000Z"))
    ).toBe(false);
    expect(
      isResearchTaskOverdue("TODO", due, new Date("2026-12-31T23:59:58.999Z"))
    ).toBe(false);
  });

  it("treats a task as overdue once the stored UTC instant has passed", () => {
    expect(
      isResearchTaskOverdue("IN_PROGRESS", due, new Date("2027-01-01T00:00:00.000Z"))
    ).toBe(true);
    expect(isResearchTaskOverdue("BLOCKED", new Date(due), new Date("2027-01-01T00:00:00.000Z"))).toBe(
      true
    );
  });

  it("never marks terminal or undated tasks overdue", () => {
    const afterDue = new Date("2027-01-01T00:00:00.000Z");
    expect(isResearchTaskOverdue("DONE", due, afterDue)).toBe(false);
    expect(isResearchTaskOverdue("CANCELLED", due, afterDue)).toBe(false);
    expect(isResearchTaskOverdue("TODO", null, afterDue)).toBe(false);
    expect(isResearchTaskOverdue("TODO", "not-a-date", afterDue)).toBe(false);
  });
});

describe("P4-T01 ResearchTask authorization", () => {
  it("requires an active workspace membership for every operation", () => {
    expect(canReadResearchTasks(null)).toBe(false);
    expect(canCreateResearchTask(null)).toBe(false);
    expect(canEditResearchTask(null, true)).toBe(false);
    expect(canTransitionResearchTaskAsActor(null, true)).toBe(false);
    expect(canArchiveResearchTask(null, true)).toBe(false);
  });

  it("lets members read and create but limits detail writes to creator or OWNER/ADMIN", () => {
    expect(canReadResearchTasks("member")).toBe(true);
    expect(canCreateResearchTask("member")).toBe(true);
    expect(canEditResearchTask("member", true)).toBe(true);
    expect(canEditResearchTask("member", false)).toBe(false);
    expect(canTransitionResearchTaskAsActor("member", true)).toBe(true);
    expect(canTransitionResearchTaskAsActor("member", false)).toBe(false);
    expect(canEditResearchTask("admin", false)).toBe(true);
    expect(canEditResearchTask("owner", false)).toBe(true);
    expect(canArchiveResearchTask("admin", false)).toBe(true);
  });

  it("lets the current assignee transition the task without granting edit/archive rights", () => {
    expect(canTransitionResearchTaskAsActor("member", false, true)).toBe(true);
    expect(canTransitionResearchTaskAsActor("member", false, false)).toBe(false);
    expect(canTransitionResearchTaskAsActor(null, false, true)).toBe(false);
    expect(canEditResearchTask("member", false)).toBe(false);
    expect(canArchiveResearchTask("member", false)).toBe(false);
  });

  it("centralizes dependency authority and the self-edge guard", () => {
    expect(TASK_DEPENDENCY_SUMMARY_LIMIT).toBe(10);
    expect(canManageTaskDependencies("member", true)).toBe(true);
    expect(canManageTaskDependencies("member", false)).toBe(false);
    expect(canManageTaskDependencies("admin", false)).toBe(true);
    expect(canManageTaskDependencies("owner", false)).toBe(true);
    expect(canManageTaskDependencies(null, true)).toBe(false);
    expect(isTaskDependencySelf("task-a", "task-a")).toBe(true);
    expect(isTaskDependencySelf("task-a", "task-b")).toBe(false);
  });

  it("centralizes typed deliverable kinds and submission/withdrawal authority", () => {
    expect(TASK_DELIVERABLE_KINDS).toEqual(["PAPER", "ANNOTATION", "TOPIC", "TEXT"]);
    expect(TASK_DELIVERABLE_SUMMARY_LIMIT).toBe(20);

    expect(canSubmitTaskDeliverable("member", true, false)).toBe(true);
    expect(canSubmitTaskDeliverable("member", false, true)).toBe(true);
    expect(canSubmitTaskDeliverable("member", false, false)).toBe(false);
    expect(canSubmitTaskDeliverable("admin", false, false)).toBe(true);
    expect(canSubmitTaskDeliverable("owner", false, false)).toBe(true);
    expect(canSubmitTaskDeliverable(null, true, true)).toBe(false);

    expect(canWithdrawTaskDeliverable("member", true, false)).toBe(true);
    expect(canWithdrawTaskDeliverable("member", false, true)).toBe(true);
    expect(canWithdrawTaskDeliverable("member", false, false)).toBe(false);
    expect(canWithdrawTaskDeliverable("admin", false, false)).toBe(true);
    expect(canWithdrawTaskDeliverable(null, true, true)).toBe(false);
  });
});
