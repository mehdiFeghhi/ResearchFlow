import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (href: string) => {
    throw new Error(`REDIRECT:${href}`);
  }
}));

const contextMock = vi.fn();
vi.mock("@/lib/workspace-context", () => ({
  getWorkspaceContext: () => contextMock()
}));

const resolveMock = vi.fn();
vi.mock("@/lib/library-catalog", () => ({
  resolveLibraryCatalogResource: (input: unknown) => resolveMock(input)
}));

import LibraryResourcePage from "./page";

function baseContext() {
  return {
    ok: true,
    user: { id: "user-1", email: "member@example.test", name: "Member" },
    workspaceId: "ws-1",
    workspace: { id: "ws-1", name: "Systems Lab", status: "ACTIVE", deletedAt: null },
    role: "member",
    membership: { id: "m-1", workspaceId: "ws-1", userId: "user-1", role: "member", status: "ACTIVE" },
    writable: true,
    source: "session"
  };
}

function render(params: { resourceId: string }) {
  return LibraryResourcePage({ params: Promise.resolve(params) });
}

describe("L1a-05 Library resource detail route", () => {
  beforeEach(() => {
    contextMock.mockReset();
    resolveMock.mockReset();
  });

  it("redirects an authorized WORKSPACE resource to the existing paper workspace", async () => {
    contextMock.mockResolvedValue(baseContext());
    resolveMock.mockResolvedValue({
      ok: true,
      resourceId: "res-1",
      paperId: "paper-1"
    });

    await expect(render({ resourceId: "res-1" })).rejects.toThrow(
      "REDIRECT:/papers/paper-1?from=library"
    );
    expect(resolveMock).toHaveBeenCalledWith({
      userId: "user-1",
      workspaceId: "ws-1",
      resourceId: "res-1"
    });
  });

  it("takes the established not-found path for every denied resource", async () => {
    contextMock.mockResolvedValue(baseContext());
    resolveMock.mockResolvedValue({
      ok: false,
      status: 404,
      reason: "NOT_FOUND",
      message: "Library resource not found"
    });

    await expect(render({ resourceId: "private-or-foreign" })).rejects.toThrow("NOT_FOUND");
  });

  it("does not resolve a resource without Workspace context", async () => {
    contextMock.mockResolvedValue({ ok: false, reason: "WORKSPACE_INACCESSIBLE" });

    await expect(render({ resourceId: "res-1" })).rejects.toThrow("NOT_FOUND");
    expect(resolveMock).not.toHaveBeenCalled();
  });
});
