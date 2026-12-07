import { describe, expect, it } from "vitest";
import {
  MAX_RESEARCH_TASK_LIMIT,
  ResearchTaskError,
  parseResearchTaskQuery
} from "./research-tasks";

describe("P4-T08 ResearchTask query contract", () => {
  it("parses the borrowed list filters used by the board and progress endpoint", () => {
    const filters = parseResearchTaskQuery(
      new URL(
        "https://example.test/api/w/ws-1/research-tasks?status=BLOCKED&priority=HIGH&assigneeId=me&overdue=true&dueBefore=2026-12-31T23:59:59.000Z&includeArchived=1&limit=9999"
      )
    );
    expect(filters).toMatchObject({
      status: "BLOCKED",
      priority: "HIGH",
      assigneeId: "me",
      overdue: true,
      includeArchived: true,
      limit: MAX_RESEARCH_TASK_LIMIT
    });
    expect(filters.dueBefore?.toISOString()).toBe("2026-12-31T23:59:59.000Z");
  });

  it("treats overdue=false and absent filters as inactive", () => {
    const filters = parseResearchTaskQuery(
      new URL("https://example.test/api/w/ws-1/research-tasks?overdue=false")
    );
    expect(filters.overdue).toBe(false);
    expect(filters.dueBefore).toBeUndefined();
    expect(filters.includeArchived).toBe(false);
    expect(filters.limit).toBe(50);
  });

  it("parses a trimmed bounded search term and ignores an empty one", () => {
    const searched = parseResearchTaskQuery(
      new URL("https://example.test/api/w/ws-1/research-tasks?q=%20replication%20")
    );
    expect(searched.q).toBe("replication");
    expect(
      parseResearchTaskQuery(new URL("https://example.test/api/w/ws-1/research-tasks?q=%20%20"))
        .q
    ).toBeUndefined();
  });

  it.each([
    "?overdue=maybe",
    "?dueBefore=not-a-date",
    "?status=IN_REVIEW",
    "?priority=HUGE",
    "?limit=0",
    `?q=${"x".repeat(201)}`
  ])("rejects malformed query %s with INVALID_INPUT", (query) => {
    expect(() =>
      parseResearchTaskQuery(new URL(`https://example.test/api/w/ws-1/research-tasks${query}`))
    ).toThrow(ResearchTaskError);
  });
});
