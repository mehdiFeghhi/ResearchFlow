import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class TopicGraphError extends Error {
    code: string;
    status: number;
    constructor(code: string, message: string, status: number) {
      super(message);
      this.name = "TopicGraphError";
      this.code = code;
      this.status = status;
    }
  }
  const fn = () => vi.fn();
  return {
    TopicGraphError,
    resolveApiWorkspace: vi.fn(),
    listTopics: fn(),
    createTopic: fn(),
    getTopic: fn(),
    updateTopic: fn(),
    getTopicHierarchy: fn(),
    moveTopic: fn(),
    listPapersForTopic: fn(),
    getTopicGraph: fn(),
    listTopicRelations: fn(),
    createTopicRelation: fn(),
    getTopicRelation: fn(),
    updateTopicRelation: fn(),
    deleteTopicRelation: fn(),
    listTopicsForPaper: fn(),
    associatePaperTopic: fn(),
    removePaperTopic: fn()
  };
});

vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("@/lib/library-access", () => ({
  listReadableLibraryPaperIds: async () => ["paper-1"],
  libraryResourceReadScopeWhere: () => ({})
}));
vi.mock("@/lib/paper-access", () => ({ canAccessPaperForUser: async () => true, canMutatePaperForUser: async () => true }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/topic-service", () => ({
  TopicGraphError: mocks.TopicGraphError,
  topicErrorResponse: (error: unknown) =>
    error instanceof mocks.TopicGraphError
      ? Response.json({ error: error.message, code: error.code }, { status: error.status })
      : (() => {
          throw error;
        })(),
  listTopics: mocks.listTopics,
  createTopic: mocks.createTopic,
  getTopic: mocks.getTopic,
  updateTopic: mocks.updateTopic,
  getTopicHierarchy: mocks.getTopicHierarchy,
  moveTopic: mocks.moveTopic,
  listPapersForTopic: mocks.listPapersForTopic,
  getTopicGraph: mocks.getTopicGraph,
  listTopicRelations: mocks.listTopicRelations,
  createTopicRelation: mocks.createTopicRelation,
  getTopicRelation: mocks.getTopicRelation,
  updateTopicRelation: mocks.updateTopicRelation,
  deleteTopicRelation: mocks.deleteTopicRelation,
  listTopicsForPaper: mocks.listTopicsForPaper,
  associatePaperTopic: mocks.associatePaperTopic,
  removePaperTopic: mocks.removePaperTopic
}));

const topicsRoute = await import("@/app/api/w/[workspaceId]/topics/route");
const topicRoute = await import("@/app/api/w/[workspaceId]/topics/[topicId]/route");
const hierarchyRoute = await import("@/app/api/w/[workspaceId]/topics/[topicId]/hierarchy/route");
const graphRoute = await import("@/app/api/w/[workspaceId]/topics/[topicId]/graph/route");
const topicPapersRoute = await import("@/app/api/w/[workspaceId]/topics/[topicId]/papers/route");
const relationsRoute = await import("@/app/api/w/[workspaceId]/topic-relations/route");
const relationRoute = await import("@/app/api/w/[workspaceId]/topic-relations/[relationId]/route");
const paperTopicsRoute = await import("@/app/api/w/[workspaceId]/papers/[paperId]/topics/route");
const paperTopicRoute = await import("@/app/api/w/[workspaceId]/papers/[paperId]/topics/[topicId]/route");

const user = { id: "u1", email: "u@example.com", name: "User" };
const workspaceId = "ws-1";

function context(role: "owner" | "admin" | "member" = "member", writable = true) {
  return {
    ok: true as const,
    user,
    workspaceId,
    workspace: { id: workspaceId, name: "Alpha", status: writable ? "ACTIVE" : "ARCHIVED", deletedAt: null },
    role,
    membership: { id: "m1", workspaceId, userId: user.id, role, status: "ACTIVE" },
    writable,
    source: "route" as const
  };
}

function okContext(role: "owner" | "admin" | "member" = "member") {
  mocks.resolveApiWorkspace.mockResolvedValue({ context: context(role), error: null });
}

function jsonRequest(method: string, body?: unknown): Request {
  return new Request(`http://localhost/api/w/${workspaceId}`, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { "content-type": "application/json" } })
  });
}

const topicDto = {
  id: "t1",
  parentId: null,
  name: "Topic",
  slug: "topic-abcdef1234",
  description: null,
  sortOrder: 0,
  depth: 0,
  archivedAt: null,
  archiveBatchId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0)
};

const relationDto = {
  id: "r1",
  type: "RELATED_TO" as const,
  sourceTopicId: "t1",
  targetTopicId: "t2",
  sourceTopic: { id: "t1", name: "A", slug: "a", archivedAt: null },
  targetTopic: { id: "t2", name: "B", slug: "b", archivedAt: null },
  createdById: "u1",
  createdAt: new Date(0),
  updatedAt: new Date(0),
  directed: false,
  symmetric: true,
  cyclesAllowed: true
};

beforeEach(() => {
  vi.clearAllMocks();
  okContext("member");
  mocks.listTopics.mockResolvedValue([topicDto]);
  mocks.createTopic.mockResolvedValue(topicDto);
  mocks.getTopic.mockResolvedValue(topicDto);
  mocks.updateTopic.mockResolvedValue({ topic: topicDto, archivedCount: 0 });
  mocks.getTopicHierarchy.mockResolvedValue({
    topic: topicDto,
    parent: null,
    ancestors: [],
    children: []
  });
  mocks.moveTopic.mockResolvedValue(topicDto);
  mocks.listPapersForTopic.mockResolvedValue([]);
  mocks.getTopicGraph.mockResolvedValue({
    rootTopicId: "t1",
    nodes: [],
    edges: [],
    truncated: false,
    nodeLimitReached: false,
    depthLimitReached: false,
    limits: { depth: 2, nodeLimit: 100 }
  });
  mocks.listTopicRelations.mockResolvedValue([relationDto]);
  mocks.createTopicRelation.mockResolvedValue(relationDto);
  mocks.getTopicRelation.mockResolvedValue(relationDto);
  mocks.updateTopicRelation.mockResolvedValue(relationDto);
  mocks.deleteTopicRelation.mockResolvedValue(undefined);
  mocks.listTopicsForPaper.mockResolvedValue([topicDto]);
  mocks.associatePaperTopic.mockResolvedValue(topicDto);
  mocks.removePaperTopic.mockResolvedValue(undefined);
});

describe("P2-T03 topic route authorization matrix", () => {
  it("allows a member to read and create topics", async () => {
    const list = await topicsRoute.GET(
      new Request(`http://localhost/api/w/${workspaceId}/topics`),
      { params: Promise.resolve({ workspaceId }) }
    );
    expect(list.status).toBe(200);
    expect(mocks.listTopics).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ workspaceId, includeArchived: false })
    );

    const created = await topicsRoute.POST(jsonRequest("POST", { name: "New Topic" }), {
      params: Promise.resolve({ workspaceId })
    });
    expect(created.status).toBe(201);
    expect(mocks.createTopic).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ workspaceId, actorId: user.id, name: "New Topic" })
    );
  });

  it("returns 400 for an invalid topic create body", async () => {
    const response = await topicsRoute.POST(jsonRequest("POST", { name: "" }), {
      params: Promise.resolve({ workspaceId })
    });
    expect(response.status).toBe(400);
    expect(mocks.createTopic).not.toHaveBeenCalled();
  });

  it("forbids a plain member from renaming, moving or archiving", async () => {
    const rename = await topicRoute.PATCH(
      jsonRequest("PATCH", { name: "Renamed" }),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(rename.status).toBe(403);
    expect(mocks.updateTopic).not.toHaveBeenCalled();

    const move = await hierarchyRoute.PATCH(
      jsonRequest("PATCH", { parentId: "t2" }),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(move.status).toBe(403);
    expect(mocks.moveTopic).not.toHaveBeenCalled();

    const archive = await topicRoute.PATCH(
      jsonRequest("PATCH", { archived: true }),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(archive.status).toBe(403);
    expect(mocks.updateTopic).not.toHaveBeenCalled();
  });

  it("allows ADMIN to update and move a topic", async () => {
    okContext("admin");

    const rename = await topicRoute.PATCH(
      jsonRequest("PATCH", { name: "Renamed" }),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(rename.status).toBe(200);
    expect(mocks.updateTopic).toHaveBeenCalled();

    const move = await hierarchyRoute.PATCH(
      jsonRequest("PATCH", { parentId: null }),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(move.status).toBe(200);
    expect(mocks.moveTopic).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ workspaceId, topicId: "t1", parentId: null })
    );
  });

  it("allows a member to create semantic edges but only creator/admin to modify them", async () => {
    const create = await relationsRoute.POST(
      jsonRequest("POST", {
        sourceTopicId: "t1",
        targetTopicId: "t2",
        type: "RELATED_TO"
      }),
      { params: Promise.resolve({ workspaceId }) }
    );
    expect(create.status).toBe(201);
    expect(mocks.createTopicRelation).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ actorId: user.id, type: "RELATED_TO" })
    );

    mocks.getTopicRelation.mockResolvedValue({ ...relationDto, createdById: "someone-else" });
    const forbidden = await relationRoute.PATCH(
      jsonRequest("PATCH", { type: "PREREQUISITE_OF" }),
      { params: Promise.resolve({ workspaceId, relationId: "r1" }) }
    );
    expect(forbidden.status).toBe(403);
    expect(mocks.updateTopicRelation).not.toHaveBeenCalled();

    mocks.getTopicRelation.mockResolvedValue(relationDto);
    const creator = await relationRoute.PATCH(
      jsonRequest("PATCH", {
        type: "PREREQUISITE_OF",
        sourceTopicId: "t1",
        targetTopicId: "t2"
      }),
      { params: Promise.resolve({ workspaceId, relationId: "r1" }) }
    );
    expect(creator.status).toBe(200);
    expect(mocks.updateTopicRelation).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        workspaceId,
        relationId: "r1",
        type: "PREREQUISITE_OF",
        sourceTopicId: "t1",
        targetTopicId: "t2"
      })
    );

    mocks.getTopicRelation.mockResolvedValue({ ...relationDto, createdById: "someone-else" });
    okContext("admin");
    const admin = await relationRoute.DELETE(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId, relationId: "r1" })
    });
    expect(admin.status).toBe(200);
    expect(mocks.deleteTopicRelation).toHaveBeenCalled();
  });

  it("validates the explicit direction contract on relation updates", async () => {
    const partial = await relationRoute.PATCH(
      jsonRequest("PATCH", { type: "PREREQUISITE_OF", sourceTopicId: "t1" }),
      { params: Promise.resolve({ workspaceId, relationId: "r1" }) }
    );
    expect(partial.status).toBe(400);
    expect(mocks.updateTopicRelation).not.toHaveBeenCalled();

    const self = await relationRoute.PATCH(
      jsonRequest("PATCH", {
        type: "PREREQUISITE_OF",
        sourceTopicId: "t1",
        targetTopicId: "t1"
      }),
      { params: Promise.resolve({ workspaceId, relationId: "r1" }) }
    );
    expect(self.status).toBe(400);
    expect(mocks.updateTopicRelation).not.toHaveBeenCalled();

    const response = await relationRoute.PATCH(
      jsonRequest("PATCH", {
        type: "PREREQUISITE_OF",
        sourceTopicId: "t2",
        targetTopicId: "t1"
      }),
      { params: Promise.resolve({ workspaceId, relationId: "r1" }) }
    );
    expect(response.status).toBe(200);
    expect(mocks.updateTopicRelation).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        relationId: "r1",
        type: "PREREQUISITE_OF",
        sourceTopicId: "t2",
        targetTopicId: "t1"
      })
    );
  });

  it("allows members to read graph and paper associations and bound traversal parameters", async () => {
    const graph = await graphRoute.GET(
      new Request(
        `http://localhost/api/w/${workspaceId}/topics/t1/graph?depth=999&limit=9999&types=RELATED_TO&includeHierarchy=false`
      ),
      { params: Promise.resolve({ workspaceId, topicId: "t1" }) }
    );
    expect(graph.status).toBe(200);
    expect(mocks.getTopicGraph).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        depth: 999,
        nodeLimit: 9999,
        types: ["RELATED_TO"],
        includeHierarchy: false
      })
    );

    const topicPapers = await topicPapersRoute.GET(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId, topicId: "t1" })
    });
    expect(topicPapers.status).toBe(200);
    expect(mocks.listPapersForTopic).toHaveBeenCalled();

    const paperTopics = await paperTopicsRoute.GET(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId, paperId: "p1" })
    });
    expect(paperTopics.status).toBe(200);
    expect(mocks.listTopicsForPaper).toHaveBeenCalled();
  });

  it("allows a member to associate and remove a paper-topic link", async () => {
    const associate = await paperTopicsRoute.POST(
      jsonRequest("POST", { topicId: "t1" }),
      { params: Promise.resolve({ workspaceId, paperId: "p1" }) }
    );
    expect(associate.status).toBe(201);
    expect(mocks.associatePaperTopic).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ workspaceId, paperId: "p1", topicId: "t1", actorId: user.id })
    );

    const remove = await paperTopicRoute.DELETE(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId, paperId: "p1", topicId: "t1" })
    });
    expect(remove.status).toBe(200);
    expect(mocks.removePaperTopic).toHaveBeenCalled();
  });

  it("propagates cross-workspace / archived workspace failures from the resolver", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace not found" }, { status: 404 })
    });
    const notFound = await topicsRoute.GET(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId })
    });
    expect(notFound.status).toBe(404);
    expect(mocks.listTopics).not.toHaveBeenCalled();

    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace is archived and read-only" }, { status: 403 })
    });
    const archived = await topicsRoute.POST(jsonRequest("POST", { name: "Nope" }), {
      params: Promise.resolve({ workspaceId })
    });
    expect(archived.status).toBe(403);
    expect(mocks.createTopic).not.toHaveBeenCalled();
  });

  it("maps service errors to stable status codes and codes", async () => {
    mocks.getTopic.mockRejectedValue(
      new mocks.TopicGraphError("TOPIC_NOT_FOUND", "Topic not found", 404)
    );
    const response = await topicRoute.GET(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId, topicId: "missing" })
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: "Topic not found",
      code: "TOPIC_NOT_FOUND"
    });
  });
});
