import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() })
}));
vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => (key: string, values?: Record<string, unknown>) => {
    if (key === "leadFormer") return `Former lead: ${values?.name}`;
    return namespace ? `${namespace}.${key}` : key;
  }
}));

import { ProjectManager } from "./project-manager";

const page = {
  projects: [
    {
      id: "project-1",
      name: "Alpha",
      description: "First project",
      archived: false,
      sortOrder: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      lead: {
        membershipId: "m-1",
        userId: "u-1",
        name: "Alice",
        state: "ACTIVE" as const
      },
      paperCount: 2,
      taskCounts: {
        total: 4,
        active: 3,
        completed: 1,
        cancelled: 0,
        overdue: 1,
        unassigned: 1
      },
      canManage: true,
      canDelete: false
    },
    {
      id: "project-2",
      name: "Beta",
      description: null,
      archived: true,
      sortOrder: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      lead: {
        membershipId: null,
        userId: null,
        name: "Bob",
        state: "FORMER" as const
      },
      paperCount: 0,
      taskCounts: {
        total: 0,
        active: 0,
        completed: 0,
        cancelled: 0,
        overdue: 0,
        unassigned: 0
      },
      canManage: true,
      canDelete: true
    }
  ],
  nextCursor: null,
  limit: 25
};

function render(role: "owner" | "member") {
  return renderToStaticMarkup(
    <ProjectManager workspaceId="ws-1" role={role} writable initialPage={page} />
  );
}

describe("Project Manager list", () => {
  it("renders the table, lead states and derived counts", () => {
    const html = render("owner");
    expect(html).toContain("projects.columnProject");
    expect(html).toContain("projects.columnLead");
    expect(html).toContain("projects.columnTasks");
    expect(html).toContain("Alpha");
    expect(html).toContain("Alice");
    expect(html).toContain("Former lead: Bob");
    expect(html).toContain("projects.taskSummary");
  });

  it("offers management controls only to OWNER/ADMIN", () => {
    const owner = render("owner");
    expect(owner).toContain("projects.createHeading");
    expect(owner).toContain("projects.editAction");
    expect(owner).toContain("projects.deleteAction");
    const member = render("member");
    expect(member).not.toContain("projects.createHeading");
    expect(member).not.toContain("projects.editAction");
    expect(member).not.toContain("projects.deleteAction");
  });
});
