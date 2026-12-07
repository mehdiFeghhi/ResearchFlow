import { describe, expect, it } from "vitest";
import { normalizeResearchTaskActivity } from "./research-task-activity-contract";

describe("WF-3A task activity contract", () => {
  it("preserves the explicit actor object returned by the task-scoped endpoint", () => {
    const item = normalizeResearchTaskActivity({
      id: "activity-1",
      type: "RESEARCH_TASK_ASSIGNED",
      actor: { id: "user-1", name: "Alice", formerMember: false },
      metadata: { assigneeId: "user-2" },
      createdAt: "2026-12-07T12:00:00.000Z"
    });
    expect(item.actor).toEqual({
      id: "user-1",
      name: "Alice",
      formerMember: false
    });
    expect(item.metadata).toEqual({ assigneeId: "user-2" });
  });

  it("normalizes the legacy global activity row shape", () => {
    const item = normalizeResearchTaskActivity({
      id: "activity-2",
      type: "RESEARCH_TASK_UPDATED",
      actorId: null,
      actorNameSnapshot: "Former Owner",
      metadata: { fields: "title" },
      createdAt: "2026-12-07T12:00:00.000Z"
    });
    expect(item.actor).toEqual({
      id: null,
      name: "Former Owner",
      formerMember: true
    });
  });

  it("uses an empty name for a genuinely unavailable actor so the UI can localize it", () => {
    const item = normalizeResearchTaskActivity({
      id: "activity-3",
      type: "RESEARCH_TASK_CREATED",
      actorId: null,
      actorNameSnapshot: null,
      metadata: null,
      createdAt: "2026-12-07T12:00:00.000Z"
    });
    expect(item.actor.name).toBe("");
    expect(item.actor.formerMember).toBe(true);
  });
});
