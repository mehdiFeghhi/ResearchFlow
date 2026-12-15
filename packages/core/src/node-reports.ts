import type { JourneyEntityTypeValue } from "./journey";

/**
 * Structured per-Node research reports on the canonical ReadingReport model.
 *
 * Templates describe the sections offered for each canonical resource family.
 * They are vocabulary only: content is persisted as a validated JSON object on
 * ReadingReport.sections and never stored in browser state.
 */
export const NODE_REPORT_SECTION_KEYS = [
  "summary",
  "objectives",
  "methodology",
  "findings",
  "evidence",
  "limitations",
  "conclusions",
  "nextSteps"
] as const;

export type NodeReportSectionKey = (typeof NODE_REPORT_SECTION_KEYS)[number];
export type NodeReportSections = Partial<Record<NodeReportSectionKey, string>>;

export const NODE_REPORT_SECTION_MAX = 12_000;
export const NODE_REPORT_TOTAL_MAX = 50_000;
export const NODE_REPORT_TITLE_MAX = 300;

const PAPER_TEMPLATE: NodeReportSectionKey[] = [
  "summary",
  "objectives",
  "methodology",
  "findings",
  "evidence",
  "limitations",
  "conclusions",
  "nextSteps"
];

const TEMPLATES: Record<JourneyEntityTypeValue, NodeReportSectionKey[]> = {
  PAPER: PAPER_TEMPLATE,
  TOPIC: ["summary", "objectives", "evidence", "limitations", "nextSteps"],
  FINDING: ["summary", "evidence", "findings", "limitations", "conclusions", "nextSteps"],
  REPORT: ["summary", "findings", "evidence", "limitations", "conclusions", "nextSteps"],
  TASK: ["summary", "objectives", "methodology", "findings", "limitations", "nextSteps"],
  WEBSITE: ["summary", "objectives", "findings", "evidence", "limitations", "conclusions", "nextSteps"]
};

export function nodeReportTemplate(entityType: JourneyEntityTypeValue): NodeReportSectionKey[] {
  return TEMPLATES[entityType] ?? PAPER_TEMPLATE;
}

/** Validate untrusted JSON into a bounded, string-only section record. */
export function normalizeReportSections(value: unknown): NodeReportSections {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Report sections must be an object");
  }
  const source = value as Record<string, unknown>;
  const result: NodeReportSections = {};
  let total = 0;
  for (const key of NODE_REPORT_SECTION_KEYS) {
    const raw = source[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "string") {
      throw new Error(`Report section ${key} must be text`);
    }
    const text = raw.replace(/\r\n/g, "\n").trim();
    if (text.length === 0) continue;
    if (text.length > NODE_REPORT_SECTION_MAX) {
      throw new Error(`Report section ${key} is too long`);
    }
    total += text.length;
    if (total > NODE_REPORT_TOTAL_MAX) {
      throw new Error("Report content is too long");
    }
    result[key] = text;
  }
  return result;
}

/** Completion is computed against the family template, never stored. */
export function reportCompletion(
  entityType: JourneyEntityTypeValue,
  sections: NodeReportSections | null | undefined
): { filled: number; total: number; percent: number } {
  const template = nodeReportTemplate(entityType);
  const filled = template.filter((key) => (sections?.[key] ?? "").trim().length > 0).length;
  return {
    filled,
    total: template.length,
    percent: template.length === 0 ? 0 : Math.round((filled / template.length) * 100)
  };
}

/** Human-readable Markdown fallback so canonical report lists stay useful. */
export function sectionsToMarkdown(
  entityType: JourneyEntityTypeValue,
  sections: NodeReportSections | null | undefined
): string {
  if (!sections) return "";
  return nodeReportTemplate(entityType)
    .map((key) => {
      const text = sections[key];
      return text ? `## ${sectionLabel(key)}\n\n${text}` : null;
    })
    .filter((value): value is string => value !== null)
    .join("\n\n");
}

export function sectionLabel(key: NodeReportSectionKey): string {
  switch (key) {
    case "summary":
      return "Summary";
    case "objectives":
      return "Objectives";
    case "methodology":
      return "Methodology";
    case "findings":
      return "Findings";
    case "evidence":
      return "Evidence";
    case "limitations":
      return "Limitations";
    case "conclusions":
      return "Conclusions";
    case "nextSteps":
      return "Next steps";
  }
}
