import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  }
}));
vi.mock("@/lib/workspace-context", () => ({
  getWorkspaceContext: async () => ({
    ok: true,
    user: { id: "u-1", email: "u@example.test", name: "User" },
    workspaceId: "ws-1",
    workspace: { id: "ws-1", name: "Lab", status: "ACTIVE", deletedAt: null },
    role: "owner",
    membership: { id: "m-1", workspaceId: "ws-1", userId: "u-1", role: "owner", status: "ACTIVE" },
    writable: true,
    source: "session"
  })
}));
vi.mock("@/components/library-resource-settings", () => ({
  LibraryResourceSettings: ({ workspaceId, view }: { workspaceId: string; view: { title: string } }) => (
    <div data-testid="settings">
      {workspaceId}:{view.title}
    </div>
  )
}));
vi.mock("@/components/library-reference-manager", () => ({
  LibraryReferenceManager: ({ initial }: { initial: { references: unknown } }) => (
    <div data-testid="references">{initial.references ? "references" : "none"}</div>
  )
}));
vi.mock("@/lib/library-references", () => ({
  getLibraryReferenceManagementData: async () => ({
    references: { tasks: [], projects: [] },
    availableTasks: [],
    availableProjects: [],
    canAddTask: false,
    canAddProject: false,
    canRemoveTask: false,
    canRemoveProject: false,
    resourceState: "ACTIVE"
  })
}));
vi.mock("@/lib/library-resource-management", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/library-resource-management")>();
  return { ...actual, getLibraryResourceManagementView: vi.fn() };
});

import ManagePage from "./page";
import {
  getLibraryResourceManagementView,
  LibraryManagementError
} from "@/lib/library-resource-management";

const viewMock = vi.mocked(getLibraryResourceManagementView);

const view = {
  resourceId: "res-1",
  paperId: "paper-1",
  title: "A Managed Resource",
  description: "Catalog description",
  ownerId: "u-1",
  ownerName: "User",
  ownerIsActiveMember: true,
  accessScope: "WORKSPACE" as const,
  state: "ACTIVE" as const,
  archivedAt: null,
  permissions: {
    read: true,
    editDescription: true,
    editTopics: true,
    changeAccessScope: true,
    archive: true,
    restore: false,
    transferOwner: true
  },
  canEditDescription: true,
  canTransferOwner: true,
  canChangeScope: false,
  canArchive: true,
  canRestore: false,
  scopeChangeBlockedBy: "RELEASE_GATE" as const,
  enabledScopes: ["WORKSPACE"] as const,
  disabledScopes: [],
  eligibleOwners: [],
  impact: {
    activeTaskReferences: 0,
    activeProjectReferences: 0,
    copiedContentCaveat: true
  }
};

describe("L1a-06 manage page", () => {
  beforeEach(() => {
    viewMock.mockReset();
  });

  it("renders the authorized management surface and a way back to the Library", async () => {
    viewMock.mockResolvedValue(view);
    const html = renderToStaticMarkup(
      await ManagePage({ params: Promise.resolve({ resourceId: "res-1" }) })
    );
    expect(html).toContain("manageTitle");
    expect(html).toContain("A Managed Resource");
    expect(html).toContain('href="/library"');
    expect(html).toContain("ws-1:A Managed Resource");
  });

  it("renders not found for an unauthorized or non-WORKSPACE resource", async () => {
    viewMock.mockRejectedValue(
      new LibraryManagementError(404, "NOT_FOUND", "Library resource not found")
    );
    await expect(
      ManagePage({ params: Promise.resolve({ resourceId: "res-1" }) })
    ).rejects.toThrow("NOT_FOUND");
  });
});
