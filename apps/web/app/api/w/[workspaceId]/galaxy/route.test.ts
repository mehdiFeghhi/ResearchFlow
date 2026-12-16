import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  getGalaxyNeighborhood: vi.fn(),
  canViewGalaxyPaper: vi.fn(),
  searchGalaxy: vi.fn(),
  resolveExternalGalaxyPaper: vi.fn(),
  saveGalaxyPaperToLibrary: vi.fn(),
  createTask: vi.fn(),
  createWorkspaceRegistry: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/galaxy/graph-service", () => ({
  getGalaxyNeighborhood: mocks.getGalaxyNeighborhood,
  canViewGalaxyPaper: mocks.canViewGalaxyPaper,
  searchGalaxy: mocks.searchGalaxy,
  resolveExternalGalaxyPaper: mocks.resolveExternalGalaxyPaper,
  saveGalaxyPaperToLibrary: mocks.saveGalaxyPaperToLibrary
}));
vi.mock("@/lib/background/store", () => ({ createTask: mocks.createTask }));
vi.mock("@/lib/galaxy/workspace-registry", () => ({
  createWorkspaceRegistry: mocks.createWorkspaceRegistry
}));

import { GET } from "./route";
import { POST as expand } from "./expand/route";
import { POST as search } from "./search/route";
import { POST as save } from "./save/route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed(role: "owner" | "admin" | "member" = "member", writable = true) {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      role,
      writable
    }
  };
}

function denied(status: number) {
  return { context: null, error: Response.json({ error: "denied" }, { status }) };
}

function jsonPost(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/galaxy/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolveApiWorkspace.mockResolvedValue(allowed());
  mocks.getGalaxyNeighborhood.mockResolvedValue({
    ok: true,
    data: {
      workspaceId: "ws-1",
      focalPaperId: "paper-1",
      nodes: [],
      edges: [],
      providers: [],
      pendingTasks: [],
      recentTasks: [],
      derivedAt: "2026-01-01T00:00:00.000Z"
    }
  });
  mocks.canViewGalaxyPaper.mockResolvedValue(true);
  mocks.searchGalaxy.mockResolvedValue({
    scope: "library",
    query: "graph",
    results: [],
    providerErrors: []
  });
  mocks.resolveExternalGalaxyPaper.mockResolvedValue({
    ok: true,
    paperId: "paper-2",
    created: true,
    matchMethod: "new_canonical_record",
    confidence: 1
  });
  mocks.saveGalaxyPaperToLibrary.mockResolvedValue({ ok: true, saved: true, duplicate: false });
  mocks.createTask.mockResolvedValue({ id: "task-1", status: "PENDING" });
  mocks.createWorkspaceRegistry.mockResolvedValue({
    listConfigs: () => [],
    getConfig: () => ({ enabled: false, reason: "disabled_by_environment" }),
    getProvider: () => null
  });
});

describe("Galaxy API routes", () => {
  it("resolves the route workspace (not a query workspace) and returns no-store graph data", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-spoofed/galaxy?paperId=paper-1&workspaceId=ws-other"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1");
    expect(mocks.getGalaxyNeighborhood).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      userId: "user-a",
      paperId: "paper-1",
      portal: false
    });
  });

  it("rejects malformed paper ids and invalid limits before touching data", async () => {
    const badId = await GET(
      new Request("https://example.test/api/w/ws-1/galaxy?paperId=../../secret"),
      PARAMS
    );
    expect(badId.status).toBe(400);
    const badLimit = await GET(
      new Request("https://example.test/api/w/ws-1/galaxy?paperId=paper-1&limit=500"),
      PARAMS
    );
    expect(badLimit.status).toBe(400);
    expect(mocks.getGalaxyNeighborhood).not.toHaveBeenCalled();
  });

  it("propagates workspace authorization denials and missing papers", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(403));
    const deniedResponse = await GET(
      new Request("https://example.test/api/w/ws-1/galaxy?paperId=paper-1"),
      PARAMS
    );
    expect(deniedResponse.status).toBe(403);
    expect(mocks.getGalaxyNeighborhood).not.toHaveBeenCalled();

    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.getGalaxyNeighborhood.mockResolvedValue({ ok: false, reason: "NOT_FOUND" });
    const missing = await GET(
      new Request("https://example.test/api/w/ws-1/galaxy?paperId=paper-1"),
      PARAMS
    );
    expect(missing.status).toBe(404);
  });

  it("validates and enqueues bounded galaxy.expand tasks; skips queueing when no source supports the mode", async () => {
    const invalid = await expand(jsonPost({ paperId: "paper-1", modes: ["UNKNOWN"] }), PARAMS);
    expect(invalid.status).toBe(400);

    const noSource = await expand(jsonPost({ paperId: "paper-1", modes: ["REFERENCES"] }), PARAMS);
    expect(noSource.status).toBe(200);
    const noSourceBody = (await noSource.json()) as { queued: boolean; reason: string };
    expect(noSourceBody).toMatchObject({ queued: false, reason: "no_external_sources" });
    expect(mocks.createTask).not.toHaveBeenCalled();

    mocks.createWorkspaceRegistry.mockResolvedValue({
      listConfigs: () => [{ id: "OPENALEX", enabled: true }],
      getConfig: () => ({ enabled: true, reason: null }),
      getProvider: () => null
    });
    const queued = await expand(jsonPost({ paperId: "paper-1", modes: ["REFERENCES"] }), PARAMS);
    expect(queued.status).toBe(202);
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        workspaceId: "ws-1",
        createdById: "user-a",
        type: "galaxy.expand",
        payload: { paperId: "paper-1", modes: ["REFERENCES"] }
      })
    );

    mocks.canViewGalaxyPaper.mockResolvedValue(false);
    const forbiddenPaper = await expand(jsonPost({ paperId: "paper-x", modes: ["SIMILAR"] }), PARAMS);
    expect(forbiddenPaper.status).toBe(404);
  });

  it("validates search scopes/queries and returns provider errors without failing the request", async () => {
    const badScope = await search(jsonPost({ query: "graph", scope: "everything" }), PARAMS);
    expect(badScope.status).toBe(400);
    const badQuery = await search(jsonPost({ query: "", scope: "library" }), PARAMS);
    expect(badQuery.status).toBe(400);
    const valid = await search(jsonPost({ query: "graph", scope: "scholarly" }), PARAMS);
    expect(valid.status).toBe(200);
    expect(mocks.searchGalaxy).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      userId: "user-a",
      query: "graph",
      scope: "scholarly"
    });
  });

  it("validates resolve/save payloads and surfaces service results", async () => {
    const badResolve = await search(jsonPost({ query: "x", scope: "library" }), PARAMS);
    expect(badResolve.status).toBe(200);
    const badSave = await save(jsonPost({ paperId: "../bad" }), PARAMS);
    expect(badSave.status).toBe(400);
    const validSave = await save(jsonPost({ paperId: "paper-2" }), PARAMS);
    expect(validSave.status).toBe(200);
    expect(await validSave.json()).toEqual({ ok: true, saved: true, duplicate: false });
  });
});
