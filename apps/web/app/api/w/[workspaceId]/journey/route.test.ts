import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  listJourneySnapshot: vi.fn(),
  listJourneyPathNodes: vi.fn(),
  createJourneyPath: vi.fn(),
  updateJourneyPath: vi.fn(),
  addJourneyNode: vi.fn(),
  updateJourneyNodeStatus: vi.fn(),
  moveJourneyNode: vi.fn(),
  removeJourneyNode: vi.fn(),
  journeyErrorResponse: vi.fn(),
  JOURNEY_NODE_PAGE_MAX: 500
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/journey", () => ({
  listJourneySnapshot: mocks.listJourneySnapshot,
  listJourneyPathNodes: mocks.listJourneyPathNodes,
  createJourneyPath: mocks.createJourneyPath,
  updateJourneyPath: mocks.updateJourneyPath,
  addJourneyNode: mocks.addJourneyNode,
  updateJourneyNodeStatus: mocks.updateJourneyNodeStatus,
  moveJourneyNode: mocks.moveJourneyNode,
  removeJourneyNode: mocks.removeJourneyNode,
  journeyErrorResponse: mocks.journeyErrorResponse,
  JOURNEY_NODE_PAGE_MAX: mocks.JOURNEY_NODE_PAGE_MAX
}));

import { GET } from "./route";
import { POST as createPath } from "./paths/route";
import { PATCH as patchPath } from "./paths/[pathId]/route";
import { GET as getPathNodes, POST as addNode } from "./paths/[pathId]/nodes/route";
import { DELETE as deleteNode, PATCH as patchNode } from "./paths/[pathId]/nodes/[nodeId]/route";
import { POST as moveNode } from "./paths/[pathId]/nodes/[nodeId]/move/route";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };
const PATH_PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", pathId: "path-1" }) };
const NODE_PARAMS = { params: Promise.resolve({ workspaceId: "ws-1", pathId: "path-1", nodeId: "node-1" }) };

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

function jsonPost(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

describe("Journey API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.listJourneySnapshot.mockResolvedValue({
      workspaceId: "ws-1",
      workspaceWritable: true,
      viewer: { id: "user-a", role: "member" },
      paths: [],
      generatedAt: "2026-12-06T00:00:00.000Z"
    });
    mocks.listJourneyPathNodes.mockResolvedValue({
      path: {
        id: "path-1",
        name: "Reading",
        colorKey: "indigo",
        owner: { id: "user-a", name: "Alice", formerMember: false },
        archivedAt: null,
        isOwner: true,
        canEdit: true,
        nodeCount: 0,
        hasMoreNodes: false,
        nextNodeCursor: null,
        nodes: [],
        createdAt: "2026-12-06T00:00:00.000Z",
        updatedAt: "2026-12-06T00:00:00.000Z"
      },
      focusFound: true
    });
    mocks.createJourneyPath.mockResolvedValue({ id: "path-1", name: "Reading" });
    mocks.updateJourneyPath.mockResolvedValue({ id: "path-1", name: "Reading" });
    mocks.addJourneyNode.mockResolvedValue({ node: { id: "node-1" }, created: true });
    mocks.updateJourneyNodeStatus.mockResolvedValue({ id: "node-1", status: "ACTIVE" });
    mocks.moveJourneyNode.mockResolvedValue(undefined);
    mocks.removeJourneyNode.mockResolvedValue(undefined);
    mocks.journeyErrorResponse.mockReturnValue(
      Response.json({ error: "failed", code: "FORBIDDEN" }, { status: 403 })
    );
  });

  it("resolves the route workspace and returns the Journey snapshot", async () => {
    const response = await GET(
      new Request("https://example.test/api/w/ws-spoofed/journey?includeArchived=1"),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1");
    expect(mocks.listJourneySnapshot).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewer: { id: "user-a", role: "member" },
      workspaceWritable: true,
      includeArchived: true,
      layoutScope: "shared"
    });
  });

  it("propagates a resolver denial without reading Journey data", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(404));
    const response = await GET(new Request("https://example.test/x"), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.listJourneySnapshot).not.toHaveBeenCalled();
  });

  it("validates the bounded snapshot node limit", async () => {
    const invalid = await GET(
      new Request("https://example.test/x?nodeLimit=501"),
      PARAMS
    );
    expect(invalid.status).toBe(400);
    expect(mocks.listJourneySnapshot).not.toHaveBeenCalled();

    const valid = await GET(
      new Request("https://example.test/x?nodeLimit=50"),
      PARAMS
    );
    expect(valid.status).toBe(200);
    expect(mocks.listJourneySnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ nodeLimit: 50 })
    );
  });

  it("reads a bounded path page with a cursor or entity focus", async () => {
    const cursorResponse = await getPathNodes(
      new Request("https://example.test/x?limit=50&cursor=cursor-1"),
      PATH_PARAMS
    );
    expect(cursorResponse.status).toBe(200);
    expect(mocks.listJourneyPathNodes).toHaveBeenLastCalledWith({
      workspaceId: "ws-1",
      viewer: { id: "user-a", role: "member" },
      workspaceWritable: true,
      pathId: "path-1",
      cursor: "cursor-1",
      limit: 50
    });

    const focusResponse = await getPathNodes(
      new Request("https://example.test/x?entityType=PAPER&entityId=paper-1"),
      PATH_PARAMS
    );
    expect(focusResponse.status).toBe(200);
    expect(mocks.listJourneyPathNodes).toHaveBeenLastCalledWith({
      workspaceId: "ws-1",
      viewer: { id: "user-a", role: "member" },
      workspaceWritable: true,
      pathId: "path-1",
      focus: { entityType: "PAPER", entityId: "paper-1" }
    });
  });

  it("rejects malformed or contradictory page queries", async () => {
    for (const query of [
      "limit=501",
      "limit=0",
      "entityType=PAPER",
      "entityId=paper-1",
      "cursor=cursor-1&entityType=PAPER&entityId=paper-1"
    ]) {
      const response = await getPathNodes(
        new Request(`https://example.test/x?${query}`),
        PATH_PARAMS
      );
      expect(response.status).toBe(400);
    }
    expect(mocks.listJourneyPathNodes).not.toHaveBeenCalled();
  });

  it("maps a hidden path page to the Journey error response", async () => {
    mocks.journeyErrorResponse.mockReturnValue(
      Response.json({ error: "Journey path not found", code: "PATH_NOT_FOUND" }, { status: 404 })
    );
    mocks.listJourneyPathNodes.mockRejectedValue(new Error("not found"));
    const response = await getPathNodes(new Request("https://example.test/x"), PATH_PARAMS);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "PATH_NOT_FOUND" });
  });

  it("creates a path for the resolved actor and rejects extra client fields", async () => {
    const invalid = await createPath(
      jsonPost("https://example.test/x", { name: "Reading", workspaceId: "ws-2" }),
      PARAMS
    );
    expect(invalid.status).toBe(400);
    expect(mocks.createJourneyPath).not.toHaveBeenCalled();

    const valid = await createPath(
      jsonPost("https://example.test/x", { name: "  Reading path  " }),
      PARAMS
    );
    expect(valid.status).toBe(201);
    expect(mocks.createJourneyPath).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      name: "Reading path"
    });
  });

  it("requires a writable workspace for path creation", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue(denied(403));
    const response = await createPath(
      jsonPost("https://example.test/x", { name: "Reading" }),
      PARAMS
    );
    expect(response.status).toBe(403);
    expect(mocks.resolveApiWorkspace).toHaveBeenCalledWith("ws-1", { writable: true });
    expect(mocks.createJourneyPath).not.toHaveBeenCalled();
  });

  it("adds only approved canonical entity types to the route path", async () => {
    const invalid = await addNode(
      jsonPost("https://example.test/x", { entityType: "PROJECT", entityId: "project-1" }),
      PATH_PARAMS
    );
    expect(invalid.status).toBe(400);
    expect(mocks.addJourneyNode).not.toHaveBeenCalled();

    const valid = await addNode(
      jsonPost("https://example.test/x", { entityType: "PAPER", entityId: "paper-1" }),
      PATH_PARAMS
    );
    expect(valid.status).toBe(201);
    expect(mocks.addJourneyNode).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      pathId: "path-1",
      entityType: "PAPER",
      entityId: "paper-1"
    });
  });

  it("returns 200 when the canonical entity is already on the path", async () => {
    mocks.addJourneyNode.mockResolvedValue({ node: { id: "node-1" }, created: false });
    const response = await addNode(
      jsonPost("https://example.test/x", { entityType: "TASK", entityId: "task-1" }),
      PATH_PARAMS
    );
    expect(response.status).toBe(200);
  });

  it("updates path fields with validated input", async () => {
    const patch = (body: unknown) =>
      new Request("https://example.test/x", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
    expect((await patchPath(patch({ colorKey: "#fff" }), PATH_PARAMS)).status).toBe(400);
    expect(mocks.updateJourneyPath).not.toHaveBeenCalled();

    const response = await patchPath(
      patch({ name: "Renamed", colorKey: "teal", archived: true }),
      PATH_PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.updateJourneyPath).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      pathId: "path-1",
      name: "Renamed",
      colorKey: "teal",
      archived: true
    });
  });

  it("updates node status and rejects unknown statuses", async () => {
    const patch = (body: unknown) =>
      new Request("https://example.test/x", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
    expect((await patchNode(patch({ status: "DONE" }), NODE_PARAMS)).status).toBe(400);
    expect(mocks.updateJourneyNodeStatus).not.toHaveBeenCalled();

    const response = await patchNode(patch({ status: "ACTIVE" }), NODE_PARAMS);
    expect(response.status).toBe(200);
    expect(mocks.updateJourneyNodeStatus).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      pathId: "path-1",
      nodeId: "node-1",
      status: "ACTIVE"
    });
  });

  it("deletes and moves nodes through the route layer", async () => {
    const response = await deleteNode(
      new Request("https://example.test/x", { method: "DELETE" }),
      NODE_PARAMS
    );
    expect(response.status).toBe(200);
    expect(mocks.removeJourneyNode).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      pathId: "path-1",
      nodeId: "node-1"
    });

    const invalid = await moveNode(
      jsonPost("https://example.test/x", { direction: "left" }),
      NODE_PARAMS
    );
    expect(invalid.status).toBe(400);
    expect(mocks.moveJourneyNode).not.toHaveBeenCalled();

    const valid = await moveNode(
      jsonPost("https://example.test/x", { direction: "down" }),
      NODE_PARAMS
    );
    expect(valid.status).toBe(200);
    expect(mocks.moveJourneyNode).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      actor: { id: "user-a", email: "a@example.test", name: "Alice" },
      pathId: "path-1",
      nodeId: "node-1",
      direction: "down"
    });
  });
});
