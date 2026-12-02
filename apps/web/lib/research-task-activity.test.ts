import { describe, expect, it, vi } from "vitest";
import {
  RESEARCH_TASK_ACTIVITY_TYPES,
  buildResearchTaskActivityMetadata,
  recordResearchTaskActivity
} from "./research-task-activity";

describe("P4-T05 ResearchTask activity taxonomy", () => {
  it("uses only RESEARCH_TASK_* human events and never the machine TASK_* set", () => {
    expect(RESEARCH_TASK_ACTIVITY_TYPES).toHaveLength(10);
    for (const type of RESEARCH_TASK_ACTIVITY_TYPES) {
      expect(type).toMatch(/^RESEARCH_TASK_/);
    }
    expect(RESEARCH_TASK_ACTIVITY_TYPES).not.toContain("TASK_CREATED");
    expect(RESEARCH_TASK_ACTIVITY_TYPES).not.toContain("TASK_COMPLETED");
  });

  it("drops titles, descriptions, deliverable text, quotes and other content", () => {
    const result = buildResearchTaskActivityMetadata({
      title: "SECRET TITLE",
      description: "SECRET DESCRIPTION",
      text: "SECRET DELIVERABLE",
      quotedText: "SECRET QUOTE",
      body: "SECRET BODY",
      path: "/tmp/secret",
      apiKey: "sk-secret",
      nested: { text: "hidden" },
      status: "TODO",
      assigneeId: "user-2",
      deliverableId: "del-1",
      kind: "TEXT"
    });
    expect(result).toEqual({
      status: "TODO",
      assigneeId: "user-2",
      deliverableId: "del-1",
      kind: "TEXT"
    });
    expect(JSON.stringify(result)).not.toMatch(/SECRET|secret|title|description|quote|body|path|apiKey/i);
  });

  it("records only the allowlisted metadata and an immutable actor snapshot", async () => {
    const create = vi.fn().mockResolvedValue({ id: "activity-1" });
    await recordResearchTaskActivity(
      { activity: { create, findMany: vi.fn() } },
      {
        workspaceId: "ws-1",
        actor: { id: "u-1", name: "Alice" },
        type: "RESEARCH_TASK_CREATED",
        taskId: "task-1",
        metadata: { status: "TODO", title: "SECRET", text: "SECRET" }
      }
    );
    const data = create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      workspaceId: "ws-1",
      actorId: "u-1",
      actorNameSnapshot: "Alice",
      type: "RESEARCH_TASK_CREATED",
      resourceType: "research_task",
      resourceId: "task-1",
      metadata: { status: "TODO" }
    });
    expect(JSON.stringify(data)).not.toContain("SECRET");
  });
});
