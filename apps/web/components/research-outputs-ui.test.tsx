import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string) =>
      namespace ? `${namespace}.${key}` : key
}));

import { ResearchOutputsPanel } from "./research-outputs-panel";

function render(workspaceActive = true) {
  return renderToStaticMarkup(
    <ResearchOutputsPanel
      workspaceId="ws-1"
      currentUserId="user-a"
      role="member"
      workspaceActive={workspaceActive}
      anchors={{ papers: [{ id: "paper-1", title: "Paper one" }], reports: [] }}
    />
  );
}

describe("P5-T01 research outputs panel", () => {
  it("renders report and finding creation surfaces and filters", () => {
    const html = render();
    expect(html).toContain('data-testid="research-outputs-panel"');
    expect(html).toContain('data-testid="reading-report-create"');
    expect(html).toContain('data-testid="research-finding-create"');
    expect(html).toContain("researchOutputs.reportTitle");
    expect(html).toContain("researchOutputs.findingStatement");
    expect(html).toContain("researchOutputs.paperAnchor");
    expect(html).toContain("researchOutputStatus.DRAFT");
    expect(html).toContain("researchOutputStatus.PUBLISHED");
    expect(html).toContain("researchOutputs.filterStatus");
    expect(html).not.toMatch(/backgroundtask|\/api\/tasks/i);
  });

  it("disables creation in an archived workspace", () => {
    const html = render(false);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>researchOutputs\.createReport<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>researchOutputs\.createFinding<\/button>/);
  });
});
