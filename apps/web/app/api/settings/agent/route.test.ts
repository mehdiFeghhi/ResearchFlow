import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getWorkspaceContext: vi.fn(),
  getExternalResearchConsent: vi.fn(),
  setExternalResearchConsent: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("@/lib/workspace-context", () => ({
  getWorkspaceContext: mocks.getWorkspaceContext,
  messageForContextFailure: (reason: string) => reason,
  statusForContextFailure: (reason: string) => (reason === "UNAUTHENTICATED" ? 401 : 404)
}));
vi.mock("@/lib/agent/consent", () => ({
  getExternalResearchConsent: mocks.getExternalResearchConsent,
  setExternalResearchConsent: mocks.setExternalResearchConsent
}));

import { GET, PUT } from "./route";

function context(role: "owner" | "admin" | "member" = "owner", writable = true) {
  return {
    ok: true as const,
    user: { id: "user-a", email: "a@example.test", name: "A" },
    workspaceId: "ws-1",
    workspace: { id: "ws-1", name: "Workspace", status: "ACTIVE", deletedAt: null },
    role,
    membership: { id: "m-1", workspaceId: "ws-1", userId: "user-a", role, status: "ACTIVE" },
    writable,
    source: "session" as const
  };
}

function put(body: unknown) {
  return new Request("https://example.test/api/settings/agent", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("/api/settings/agent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getWorkspaceContext.mockResolvedValue(context("owner"));
    mocks.getExternalResearchConsent.mockResolvedValue({ enabled: false, updatedAt: null });
    mocks.setExternalResearchConsent.mockResolvedValue({
      enabled: true,
      updatedAt: new Date("2026-12-13T00:00:00.000Z")
    });
  });

  it("returns 401 when the session has no workspace", async () => {
    mocks.getWorkspaceContext.mockResolvedValue({ ok: false, reason: "UNAUTHENTICATED" });
    expect((await GET()).status).toBe(401);
  });

  it("denies a member", async () => {
    mocks.getWorkspaceContext.mockResolvedValue(context("member"));
    expect((await GET()).status).toBe(403);
    expect((await PUT(put({ externalResearchEnabled: true }))).status).toBe(403);
    expect(mocks.setExternalResearchConsent).not.toHaveBeenCalled();
  });

  it("reports the fail-closed default", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ externalResearchEnabled: false, updatedAt: null });
  });

  it("enables consent for an owner and records the actor", async () => {
    const response = await PUT(put({ externalResearchEnabled: true }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      externalResearchEnabled: true,
      updatedAt: "2026-12-13T00:00:00.000Z"
    });
    expect(mocks.setExternalResearchConsent).toHaveBeenCalledWith({
      db: {},
      workspaceId: "ws-1",
      workspaceName: "Workspace",
      actorId: "user-a",
      actorName: "A",
      enabled: true
    });
  });

  it("rejects unknown fields and non-boolean values", async () => {
    expect((await PUT(put({ externalResearchEnabled: true, workspaceId: "other" }))).status).toBe(400);
    expect((await PUT(put({ externalResearchEnabled: "yes" }))).status).toBe(400);
    expect(mocks.setExternalResearchConsent).not.toHaveBeenCalled();
  });

  it("refuses to change an archived workspace", async () => {
    mocks.getWorkspaceContext.mockResolvedValue(context("owner", false));
    expect((await PUT(put({ externalResearchEnabled: true }))).status).toBe(403);
  });
});
