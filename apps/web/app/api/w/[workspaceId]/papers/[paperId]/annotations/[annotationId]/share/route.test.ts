import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser: async () => true }));

const { prismaMock, txMock, resolveApiWorkspace } = vi.hoisted(() => ({
  prismaMock: {
    annotation: { findFirst: vi.fn() },
    $transaction: vi.fn()
  },
  txMock: {
    annotation: { updateMany: vi.fn() },
    auditEvent: { create: vi.fn() },
    activity: { create: vi.fn() }
  },
  resolveApiWorkspace: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));

const { POST } = await import("./route");

const context = {
  workspaceId: "ws-1",
  workspace: { id: "ws-1", name: "Research Team", status: "ACTIVE", deletedAt: null },
  user: { id: "author-1", email: "author@example.com", name: "Author" },
  role: "member"
};

const request = (body: unknown = {}) =>
  new Request("http://localhost/api/w/ws-1/papers/paper-1/annotations/annotation-1/share", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
const params = {
  params: Promise.resolve({ workspaceId: "ws-1", paperId: "paper-1", annotationId: "annotation-1" })
};

async function json(response: Response) {
  return (await response.json()) as Record<string, unknown>;
}

describe("POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveApiWorkspace.mockResolvedValue({ context, error: null });
    prismaMock.$transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(txMock)
    );
    prismaMock.annotation.findFirst.mockResolvedValue({
      id: "annotation-1",
      visibility: "PERSONAL",
      sharedAt: null
    });
    txMock.annotation.updateMany.mockResolvedValue({ count: 1 });
    txMock.auditEvent.create.mockResolvedValue({ id: "audit-1" });
    txMock.activity.create.mockResolvedValue({ id: "activity-1" });
  });

  it("shares an author's PERSONAL annotation and emits one audit row and one activity row", async () => {
    const response = await POST(request(), params);
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ ok: true, shared: true, visibility: "WORKSPACE" });

    expect(resolveApiWorkspace).toHaveBeenCalledWith("ws-1", { writable: true });
    expect(prismaMock.annotation.findFirst.mock.calls[0]?.[0]).toMatchObject({
      where: {
        id: "annotation-1",
        workspaceId: "ws-1",
        paperId: "paper-1",
        authorId: "author-1",
        OR: [{ visibility: "WORKSPACE" }, { authorId: "author-1" }]
      }
    });
    expect(txMock.annotation.updateMany.mock.calls[0]?.[0]).toMatchObject({
      where: {
        id: "annotation-1",
        workspaceId: "ws-1",
        paperId: "paper-1",
        authorId: "author-1",
        visibility: "PERSONAL"
      },
      data: { visibility: "WORKSPACE" }
    });
    expect(txMock.annotation.updateMany.mock.calls[0]?.[0].data.sharedAt).toBeInstanceOf(Date);

    expect(txMock.auditEvent.create.mock.calls[0]?.[0].data).toMatchObject({
      workspaceId: "ws-1",
      workspaceName: "Research Team",
      actorId: "author-1",
      actorName: "Author",
      action: "CONTENT_SHARED",
      targetType: "annotation",
      targetId: "annotation-1"
    });
    expect(txMock.activity.create.mock.calls[0]?.[0].data).toMatchObject({
      workspaceId: "ws-1",
      actorId: "author-1",
      type: "CONTENT_SHARED",
      resourceType: "annotation",
      resourceId: "annotation-1",
      metadata: { paperId: "paper-1", annotationId: "annotation-1" }
    });
    expect(txMock.auditEvent.create).toHaveBeenCalledTimes(1);
    expect(txMock.activity.create).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for a non-author (including an owner) without reading or emitting", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: { ...context, role: "owner", user: { ...context.user, id: "owner-1" } },
      error: null
    });
    prismaMock.annotation.findFirst.mockResolvedValue(null);

    const response = await POST(request(), params);
    expect(response.status).toBe(404);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(txMock.auditEvent.create).not.toHaveBeenCalled();
    expect(txMock.activity.create).not.toHaveBeenCalled();
  });

  it("propagates the resolver's 404 for a non-member without touching the annotation", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace not found" }, { status: 404 })
    });

    const response = await POST(request(), params);
    expect(response.status).toBe(404);
    expect(prismaMock.annotation.findFirst).not.toHaveBeenCalled();
  });

  it("propagates 403 for an archived workspace", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace is archived and read-only" }, { status: 403 })
    });

    const response = await POST(request(), params);
    expect(response.status).toBe(403);
    expect(resolveApiWorkspace).toHaveBeenCalledWith("ws-1", { writable: true });
    expect(prismaMock.annotation.findFirst).not.toHaveBeenCalled();
  });

  it("propagates 401 for an unauthenticated request", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Authentication required" }, { status: 401 })
    });

    expect((await POST(request(), params)).status).toBe(401);
    expect(prismaMock.annotation.findFirst).not.toHaveBeenCalled();
  });

  it("is idempotent for an already-WORKSPACE annotation", async () => {
    const already = new Date("2026-11-27T00:00:00.000Z");
    prismaMock.annotation.findFirst.mockResolvedValue({
      id: "annotation-1",
      visibility: "WORKSPACE",
      sharedAt: already
    });

    const response = await POST(request(), params);
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ ok: true, shared: false, visibility: "WORKSPACE" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(txMock.auditEvent.create).not.toHaveBeenCalled();
    expect(txMock.activity.create).not.toHaveBeenCalled();
  });

  it("emits nothing when a concurrent share won the race (conditional update matches zero rows)", async () => {
    txMock.annotation.updateMany.mockResolvedValue({ count: 0 });

    const response = await POST(request(), params);
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ ok: true, shared: false });
    expect(txMock.auditEvent.create).not.toHaveBeenCalled();
    expect(txMock.activity.create).not.toHaveBeenCalled();
  });

  it("rejects an unexpected request body with 400 before any database work", async () => {
    const response = await POST(request({ visibility: "PERSONAL" }), params);
    expect(response.status).toBe(400);
    expect(prismaMock.annotation.findFirst).not.toHaveBeenCalled();
  });

  it("returns 404 when the annotation id does not match the paper in the route", async () => {
    prismaMock.annotation.findFirst.mockResolvedValue(null);
    expect((await POST(request(), params)).status).toBe(404);
    expect(txMock.annotation.updateMany).not.toHaveBeenCalled();
  });
});

describe("P3-T05 one-way share guards", () => {
  it("exposes only POST on the share route and no unshare route anywhere", async () => {
    const shareDir = resolve(
      process.cwd(),
      "app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share"
    );
    const entries = (await readdir(shareDir)).filter((name) => name === "route.ts" || name.endsWith(".test.ts"));
    expect(entries.filter((name) => !name.endsWith(".test.ts"))).toEqual(["route.ts"]);
    const source = await readFile(resolve(shareDir, "route.ts"), "utf8");
    expect(source).toMatch(/export const POST = withApiCorrelation\(POSTHandler\);/);
    expect(source).not.toMatch(/export const (DELETE|PATCH|PUT)\b/);
    expect(source).not.toMatch(/CONTENT_UNSHARED|data:\s*\{[^}]*visibility:\s*["']PERSONAL["']/);

    async function routeFiles(dir: string): Promise<string[]> {
      const entries = await readdir(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) files.push(...(await routeFiles(path)));
        else if (entry.name === "route.ts") files.push(path);
      }
      return files;
    }
    const routes = await routeFiles(resolve(process.cwd(), "app/api"));
    expect(routes.length).toBeGreaterThan(0);
    for (const path of routes) {
      const code = await readFile(path, "utf8");
      expect(code, `no unshare route in ${path}`).not.toMatch(/CONTENT_UNSHARED|export async function DELETE[^\n]*[Uu]nshare/);
    }
  });

  it("sets sharedAt only through the share route, never on a default WORKSPACE create", async () => {
    const createRoute = await readFile(
      resolve(process.cwd(), "app/api/papers/[paperId]/annotations/route.ts"),
      "utf8"
    );
    expect(createRoute).not.toMatch(/sharedAt|CONTENT_SHARED/);
  });
});
