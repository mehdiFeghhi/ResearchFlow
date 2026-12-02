import { describe, expect, it } from "vitest";
import {
  FINDING_RELATION_KINDS,
  FINDING_RELATION_PROVENANCES,
  READING_REPORT_STATUSES,
  RESEARCH_FINDING_PROVENANCES,
  RESEARCH_FINDING_STATUSES,
  canArchiveResearchOutput,
  canCreateResearchOutput,
  canEditResearchOutput,
  canPublishResearchOutput,
  canPublishResearchOutputStatus,
  canReadResearchOutputs,
  canShareResearchOutput,
  isFindingRelationSelf,
  normalizeVisibility
} from "../src/research-outputs";
import { visibleResearchOutputWhere } from "../src/visibility";

describe("P5-T01 research output vocabulary", () => {
  it("keeps the approved first-slice statuses and provenance values", () => {
    expect(READING_REPORT_STATUSES).toEqual(["DRAFT", "PUBLISHED"]);
    expect(RESEARCH_FINDING_STATUSES).toEqual(["DRAFT", "PUBLISHED"]);
    expect(RESEARCH_FINDING_PROVENANCES).toEqual(["HUMAN", "AI_ASSISTED"]);
    expect(FINDING_RELATION_KINDS).toEqual([
      "SUPPORTS",
      "CONTRADICTS",
      "EXTENDS",
      "RELATED_TO",
      "DERIVED_FROM"
    ]);
    expect(FINDING_RELATION_PROVENANCES).toEqual(["HUMAN", "AI_SUGGESTED"]);
  });

  it("does not invent review, discussion or citation states", () => {
    expect(READING_REPORT_STATUSES).not.toContain("IN_REVIEW");
    expect(RESEARCH_FINDING_STATUSES).not.toContain("SHARED");
  });
});

describe("P5-T01 research output authorization", () => {
  it("requires an active membership for reads and creates", () => {
    expect(canReadResearchOutputs(null)).toBe(false);
    expect(canCreateResearchOutput(null)).toBe(false);
    expect(canReadResearchOutputs("member")).toBe(true);
    expect(canCreateResearchOutput("member")).toBe(true);
  });

  it("lets authors edit and lets OWNER/ADMIN moderate only WORKSPACE content", () => {
    expect(canEditResearchOutput("member", true, "PERSONAL")).toBe(true);
    expect(canEditResearchOutput("member", false, "WORKSPACE")).toBe(false);
    expect(canEditResearchOutput("admin", false, "WORKSPACE")).toBe(true);
    expect(canEditResearchOutput("owner", false, "WORKSPACE")).toBe(true);
    expect(canEditResearchOutput("admin", false, "PERSONAL")).toBe(false);
    expect(canEditResearchOutput("owner", false, "PERSONAL")).toBe(false);
    expect(canEditResearchOutput(null, true, "WORKSPACE")).toBe(false);
  });

  it("keeps sharing author-only and publish/archive aligned with edit authority", () => {
    expect(canShareResearchOutput("member", true)).toBe(true);
    expect(canShareResearchOutput("owner", false)).toBe(false);
    expect(canPublishResearchOutput("member", true, "PERSONAL")).toBe(true);
    expect(canArchiveResearchOutput("admin", false, "WORKSPACE")).toBe(true);
    expect(canArchiveResearchOutput("admin", false, "PERSONAL")).toBe(false);
  });

  it("allows only the approved one-way publication and self-loop rejection", () => {
    expect(canPublishResearchOutputStatus("DRAFT")).toBe(true);
    expect(canPublishResearchOutputStatus("PUBLISHED")).toBe(false);
    expect(isFindingRelationSelf("a", "a")).toBe(true);
    expect(isFindingRelationSelf("a", "b")).toBe(false);
  });
});

describe("P5-T01 visibility", () => {
  it("defaults unknown visibility to WORKSPACE and keeps PERSONAL explicit", () => {
    expect(normalizeVisibility(undefined)).toBe("WORKSPACE");
    expect(normalizeVisibility(null)).toBe("WORKSPACE");
    expect(normalizeVisibility("PERSONAL")).toBe("PERSONAL");
    expect(normalizeVisibility("WORKSPACE")).toBe("WORKSPACE");
  });

  it("builds the D-02 author-or-WORKSPACE predicate", () => {
    expect(visibleResearchOutputWhere("user-a")).toEqual({
      OR: [{ visibility: "WORKSPACE" }, { authorId: "user-a" }]
    });
  });
});
