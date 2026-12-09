import { describe, expect, it } from "vitest";
import {
  buildResearchTaskListSearch,
  buildResearchTaskProgressQuery,
  buildResearchTaskQuery,
  buildResearchTaskSelectionHref,
  dependencyCandidates,
  displayDueDate,
  dueDateInputToIso,
  groupResearchTaskItemsByStatus,
  isoToDueDateInput,
  mergeResearchTaskPages,
  parseResearchTaskListState,
  parseResearchTaskWorkState,
  researchTaskBoardStatuses,
  type ResearchTaskItem
} from "./research-task-ui";

function task(id: string, overrides: Partial<ResearchTaskItem> = {}): ResearchTaskItem {
  return {
    id,
    title: `Task ${id}`,
    description: null,
    status: "TODO",
    priority: "MEDIUM",
    dueAt: null,
    projectId: null,
    project: null,
    createdBy: { id: "user-a", name: "Alice", formerMember: false },
    assignee: null,
    blockedBy: [],
    blocks: [],
    deliverables: [],
    blockedByTotal: 0,
    blocksTotal: 0,
    deliverableTotal: 0,
    completedAt: null,
    archivedAt: null,
    overdue: false,
    createdAt: "2026-01-10T12:00:00.000Z",
    updatedAt: "2026-01-10T12:00:00.000Z",
    ...overrides
  };
}

describe("P4-T01 research task UI helpers", () => {
  it("builds a workspace task query with every supported filter", () => {
    const query = buildResearchTaskQuery(
      { status: "IN_PROGRESS", priority: "HIGH", assigneeId: "me", includeArchived: true },
      "cursor-1"
    );
    const params = new URLSearchParams(query.replace(/^\?/, ""));
    expect(params.get("status")).toBe("IN_PROGRESS");
    expect(params.get("priority")).toBe("HIGH");
    expect(params.get("assigneeId")).toBe("me");
    expect(params.get("includeArchived")).toBe("true");
    expect(params.get("cursor")).toBe("cursor-1");
  });

  it("supports the unassigned and explicit member assignee filters", () => {
    expect(buildResearchTaskQuery({ assigneeId: "unassigned" })).toBe("?assigneeId=unassigned");
    expect(buildResearchTaskQuery({ assigneeId: "user-b" })).toBe("?assigneeId=user-b");
  });

  it("builds the same bounded search filter for the list and progress rollups", () => {
    const filters = { q: "replication study", status: "TODO" as const };
    const list = buildResearchTaskQuery(filters);
    const progress = buildResearchTaskProgressQuery(filters);
    expect(list).toBe(progress);
    expect(new URLSearchParams(list.replace(/^\?/, "")).get("q")).toBe("replication study");
  });

  it("round-trips the Workspace Task table state, selection, and cursor", () => {
    const state = parseResearchTaskWorkState(
      "?view=table&q=%20protein%20&status=BLOCKED&task=task-1&cursor=cursor-1"
    );
    expect(state.view).toBe("table");
    expect(state.filters.q).toBe("protein");
    expect(state.filters.status).toBe("BLOCKED");
    expect(state.taskId).toBe("task-1");
    expect(state.cursor).toBe("cursor-1");
    expect(parseResearchTaskWorkState("?view=nope&task=%20").view).toBe("list");
    expect(parseResearchTaskWorkState("?view=nope&task=%20").taskId).toBeUndefined();
  });

  it("builds a selection link that preserves the current table/filter state", () => {
    expect(
      buildResearchTaskSelectionHref(
        "/w/ws-1/work/tasks",
        { view: "table", filters: { q: "paper", priority: "HIGH" } },
        "task-9"
      )
    ).toBe("/w/ws-1/work/tasks?view=table&q=paper&priority=HIGH&task=task-9");
  });

  it("builds the overdue and inclusive due-before filters identically for list and progress", () => {
    const filters = {
      overdue: true,
      dueBefore: "2027-01-01T00:00:00.000Z"
    };
    const listQuery = buildResearchTaskQuery(filters);
    const progressQuery = buildResearchTaskProgressQuery(filters);
    expect(progressQuery).toBe(listQuery);
    const params = new URLSearchParams(listQuery.replace(/^\?/, ""));
    expect(params.get("overdue")).toBe("true");
    expect(params.get("dueBefore")).toBe("2027-01-01T00:00:00.000Z");
  });

  it("round-trips shareable board/list URL state and ignores invalid values", () => {
    const state = {
      view: "board" as const,
      filters: {
        status: "BLOCKED" as const,
        priority: "HIGH" as const,
        assigneeId: "me",
        overdue: true,
        includeArchived: true
      }
    };
    const search = buildResearchTaskListSearch(state);
    expect(parseResearchTaskListState(search)).toEqual(state);
    expect(parseResearchTaskListState("?view=board&status=NOPE&priority=HUGE")).toEqual({
      view: "board",
      filters: {}
    });
    expect(buildResearchTaskListSearch({ view: "list", filters: {} })).toBe("");
  });

  it("groups loaded tasks into every status column without reordering", () => {
    const items = [
      task("a", { status: "TODO" }),
      task("b", { status: "DONE" }),
      task("c", { status: "TODO" }),
      task("d", { status: "IN_PROGRESS" })
    ];
    const grouped = groupResearchTaskItemsByStatus(items);
    expect(grouped.TODO.map((row) => row.id)).toEqual(["a", "c"]);
    expect(grouped.DONE.map((row) => row.id)).toEqual(["b"]);
    expect(grouped.BLOCKED).toEqual([]);
    expect(grouped.CANCELLED).toEqual([]);
    expect(researchTaskBoardStatuses()).toEqual(["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"]);
    expect(researchTaskBoardStatuses("BLOCKED")).toEqual(["BLOCKED"]);
  });

  it("omits archived rows unless explicitly requested", () => {
    expect(buildResearchTaskQuery({}, null)).toBe("");
    expect(buildResearchTaskQuery({ includeArchived: false })).toBe("");
  });

  it("merges cursor pages without duplicates and keeps the first occurrence", () => {
    const merged = mergeResearchTaskPages(
      [task("a"), task("b")],
      [task("b"), task("c", { status: "DONE" })]
    );
    expect(merged.map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(merged[1]?.status).toBe("TODO");
  });

  it("offers only loaded, non-archived, not-already-linked dependency candidates", () => {
    const target = task("a", {
      blockedBy: [
        {
          dependencyId: "dep-1",
          task: { id: "b", title: "Task b", status: "TODO", archived: false }
        }
      ]
    });
    const candidates = dependencyCandidates(
      [target, task("b"), task("c"), task("d", { archivedAt: "2026-01-01T00:00:00.000Z" })],
      target
    );
    expect(candidates.map((candidate) => candidate.id)).toEqual(["c"]);
    expect(dependencyCandidates([target], task("a", { archivedAt: "2026-01-01T00:00:00.000Z" }))).toEqual([]);
  });

  it("maps a date input to the end of that UTC day and back", () => {
    const iso = dueDateInputToIso("2026-12-31");
    expect(iso).toBe("2026-12-31T23:59:59.000Z");
    expect(isoToDueDateInput(iso)).toBe("2026-12-31");
    expect(isoToDueDateInput(null)).toBe("");
    expect(dueDateInputToIso("not-a-date")).toBeNull();
    expect(dueDateInputToIso("2026-12-31")!).toBe("2026-12-31T23:59:59.000Z");
    expect(displayDueDate("2026-12-31T23:59:59.000Z")).toBe("2026-12-31");
    expect(displayDueDate(null)).toBeNull();
  });
});
