import { describe, expect, it } from "vitest";
import {
  NODE_REPORT_SECTION_KEYS,
  nodeReportTemplate,
  normalizeReportSections,
  reportCompletion,
  sectionsToMarkdown
} from "./node-reports";

describe("node report templates and validation", () => {
  it("gives each canonical node family a deliberate template", () => {
    expect(nodeReportTemplate("PAPER")).toEqual([...NODE_REPORT_SECTION_KEYS]);
    expect(nodeReportTemplate("TASK")).toContain("methodology");
    expect(nodeReportTemplate("TOPIC")).not.toContain("methodology");
    expect(nodeReportTemplate("FINDING")).toContain("conclusions");
    expect(nodeReportTemplate("REPORT")).toContain("findings");
  });

  it("normalizes text, ignores unknown keys and empty values", () => {
    const sections = normalizeReportSections({
      summary: "  Field summary\r\nline two  ",
      objectives: "   ",
      unknown: "ignored"
    });
    expect(sections).toEqual({ summary: "Field summary\nline two" });
  });

  it("rejects non-string, oversized and non-object section payloads", () => {
    expect(() => normalizeReportSections([])).toThrow();
    expect(() => normalizeReportSections({ summary: 12 })).toThrow();
    expect(() => normalizeReportSections({ summary: "x".repeat(12_001) })).toThrow();
  });

  it("computes completion against the family template and renders Markdown", () => {
    const completion = reportCompletion("TOPIC", { summary: "Short", objectives: "Goal" });
    expect(completion.total).toBe(5);
    expect(completion.filled).toBe(2);
    expect(completion.percent).toBe(40);
    const md = sectionsToMarkdown("TOPIC", { summary: "Short", objectives: "Goal" });
    expect(md).toContain("## Summary");
    expect(md).toContain("Goal");
  });
});
