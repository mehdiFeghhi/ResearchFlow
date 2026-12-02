import { describe, expect, it } from "vitest";
import {
  buildReadingReportQuery,
  buildResearchFindingQuery,
  mergeResearchOutputPages
} from "./research-output-ui";

describe("P5-T01 research output UI helpers", () => {
  it("builds report and finding queries with composed filters", () => {
    const filters = {
      status: "DRAFT" as const,
      includeArchived: true,
      paperId: "paper-1",
      reportId: "report-1"
    };
    const report = new URLSearchParams(buildReadingReportQuery(filters, "cursor-1").slice(1));
    expect(report.get("status")).toBe("DRAFT");
    expect(report.get("includeArchived")).toBe("true");
    expect(report.get("paperId")).toBe("paper-1");
    expect(report.get("reportId")).toBe("report-1");
    expect(report.get("cursor")).toBe("cursor-1");

    expect(buildResearchFindingQuery({ reportId: "report-1" })).toBe("?reportId=report-1");
    expect(buildReadingReportQuery({})).toBe("");
  });

  it("merges pages without duplicating ids", () => {
    expect(
      mergeResearchOutputPages(
        [{ id: "a" }, { id: "b" }],
        [{ id: "b" }, { id: "c" }]
      ).map((row) => row.id)
    ).toEqual(["a", "b", "c"]);
  });
});
