import { describe, expect, it, vi } from "vitest";

const resolverResult = {
  ok: true as const,
  resource: {
    id: "res-1",
    workspaceId: "ws-1",
    category: "PAPER" as const,
    title: "A Catalog Resource",
    description: null,
    ownerId: null,
    ownerNameSnapshot: "Unassigned",
    accessScope: "WORKSPACE" as const,
    state: "ACTIVE" as const,
    archivedAt: null,
    paperId: "paper-1",
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z")
  },
  membership: {
    id: "m-1",
    workspaceId: "ws-1",
    userId: "user-1",
    role: "member",
    status: "ACTIVE"
  },
  workspace: { id: "ws-1", status: "ACTIVE", deletedAt: null },
  permissions: {
    read: true,
    editDescription: false,
    editTopics: false,
    changeAccessScope: false,
    archive: false,
    restore: false,
    transferOwner: false
  }
};

vi.mock("./library-access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./library-access")>();
  return {
    ...actual,
    resolveLibraryResourceAccess: vi.fn(async () => resolverResult)
  };
});

import { resolveLibraryCatalogResource } from "./library-catalog";

/**
 * Structural guards for the detail bridge. The real tenant/scope proof lives in
 * `library-catalog.db.test.ts`; these two tests cover branches that cannot be
 * produced through the database because the composite FK prevents a
 * LibraryResource without a WorkspacePaper.
 */
describe("L1a-05 library detail structural guards", () => {
  it("does not expose a resource whose WorkspacePaper association is missing", async () => {
    const db = {
      workspacePaper: { findUnique: vi.fn(async () => null) }
    } as never;

    const result = await resolveLibraryCatalogResource(
      { userId: "user-1", workspaceId: "ws-1", resourceId: "res-1" },
      db
    );

    expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(result).not.toHaveProperty("paperId");
  });

  it("does not bridge a PRIVATE resource to the paper workspace", async () => {
    const { resolveLibraryResourceAccess } = await import("./library-access");
    vi.mocked(resolveLibraryResourceAccess).mockResolvedValueOnce({
      ...resolverResult,
      resource: { ...resolverResult.resource, accessScope: "PRIVATE" }
    });
    const findUnique = vi.fn(async () => ({ workspaceId: "ws-1", paperId: "paper-1" }));
    const db = { workspacePaper: { findUnique } } as never;

    const result = await resolveLibraryCatalogResource(
      { userId: "user-1", workspaceId: "ws-1", resourceId: "res-1" },
      db
    );

    expect(result).toMatchObject({ ok: false, status: 404, reason: "NOT_FOUND" });
    expect(findUnique).not.toHaveBeenCalled();
  });
});
