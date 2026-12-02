import { describe, expect, it, vi } from "vitest";

const archiveMock = vi.fn(async () => ({ state: "ARCHIVED" }));

vi.mock("@/lib/auth", () => ({
  requireCurrentUser: async () => ({ id: "u-1", workspaceId: "ws-1", role: "member" })
}));
vi.mock("@/lib/library-resource-management", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/library-resource-management")>();
  return { ...actual, archiveLibraryResourceForPaper: archiveMock };
});

const { POST } = await import("./route");

describe("archiving a paper from the library", () => {
  it("delegates to the audited lifecycle service with the server identity", async () => {
    const response = await POST(
      new Request("http://localhost/api/papers/p-1/remove", { method: "POST" }),
      { params: Promise.resolve({ paperId: "p-1" }) }
    );

    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(archiveMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      paperId: "p-1",
      confirm: true
    });
  });

  it("maps a lifecycle denial to its status and code", async () => {
    const { LibraryManagementError } = await import("@/lib/library-resource-management");
    archiveMock.mockRejectedValueOnce(
      new LibraryManagementError(403, "FORBIDDEN", "Only the owner may archive")
    );
    const response = await POST(
      new Request("http://localhost/api/papers/p-1/remove", { method: "POST" }),
      { params: Promise.resolve({ paperId: "p-1" }) }
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Only the owner may archive",
      code: "FORBIDDEN"
    });
  });
});
