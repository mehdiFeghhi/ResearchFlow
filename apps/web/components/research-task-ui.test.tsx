import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string, values?: Record<string, unknown>) => {
      if (namespace === "researchTasks" && key === "createdBy") return `Created by ${values?.name}`;
      if (namespace === "researchTasks" && key === "due") return `Due ${values?.date}`;
      return namespace ? `${namespace}.${key}` : key;
    }
}));

import { ResearchTaskPanel } from "./research-task-panel";

function render(workspaceActive = true) {
  return renderToStaticMarkup(
    <ResearchTaskPanel
      workspaceId="ws-1"
      currentUserId="user-a"
      role="member"
      workspaceActive={workspaceActive}
      anchorOptions={{ papers: [], topics: [], annotations: [] }}
      projects={[{ id: "project-1", name: "Alpha", archived: false }]}
    />
  );
}

describe("P4-T01 research task panel", () => {
  it("renders the human task surface and create form without machine task controls", () => {
    const html = render();
    expect(html).toContain('data-testid="research-task-panel"');
    expect(html).toContain('data-testid="research-task-create"');
    expect(html).toContain("researchTasks.taskTitle");
    expect(html).toContain("researchTasks.priority");
    expect(html).toContain("researchTasks.dueDate");
    expect(html).toContain("researchTaskStatus.TODO");
    expect(html).toContain("researchTaskPriority.MEDIUM");
    expect(html).toContain("researchTasks.allAssignees");
    expect(html).toContain("researchTasks.myTasks");
    expect(html).toContain("researchTasks.unassigned");
    expect(html).toContain('data-testid="research-task-view-toggle"');
    expect(html).toContain("researchTasks.viewBoard");
    expect(html).toContain("researchTasks.overdueOnly");
    expect(html).toContain("researchTasks.projectLabel");
    expect(html).toContain("researchTasks.allProjects");
    expect(html).toContain("researchTasks.filterProject");
    expect(html).toContain('data-testid="research-task-progress"');
    expect(html).toContain("researchTasks.progressTitle");
    expect(html).toContain('aria-label="researchTasks.viewMode"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-labelledby="research-task-progress-title"');
    expect(html).not.toMatch(/backgroundtask|\/api\/tasks/i);
  });

  it("disables creation in an archived workspace", () => {
    const html = render(false);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>researchTasks\.create<\/button>/);
  });
});
