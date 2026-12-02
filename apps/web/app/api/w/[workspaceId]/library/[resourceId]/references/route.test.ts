import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveMock = vi.fn();

vi.mock("@/lib/api-workspace", () => ({
  resolveApiWorkspace: (...args: unknown[]) => resolveMock(...args)
}));

vi.mock("@/lib/library-references", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/library-references")>();
  return {
    ...actual,
    getLibraryReferenceManagementData: vi.fn(),
    createLibraryTaskReference: vi.fn(),
    removeLibraryTaskReference: vi.fn(),
    createLibraryProjectReference: vi.fn(),
    removeLibraryProjectReference: vi.fn()
  };
});

import { GET } from "./route";
import { POST as POST_TASK } from "./tasks/route";
import { DELETE as DELETE_TASK } from "./tasks/[taskId]/route";
import { POST as POST_PROJECT } from "./projects/route";
import { DELETE as DELETE_PROJECT } from "./projects/[projectId]/route";
import {
  createLibraryProjectReference,
  createLibraryTaskReference,
  getLibraryReferenceManagementData,
  LibraryReferenceError,
  removeLibraryProjectReference,
  removeLibraryTaskReference
} from "@/lib/library-references";

const getMock = vi.mocked(getLibraryReferenceManagementData);
const createTaskMock = vi.mocked(createLibraryTaskReference);
const removeTaskMock = vi.mocked(removeLibraryTaskReference);
const createProjectMock = vi.mocked(createLibraryProjectReference);
const removeProjectMock = vi.mocked(removeLibraryProjectReference);

const context = {
  ok: true as const,
  user: { id: "u-1", email: "u@example.test", name: "User" },
  workspaceId: "ws-1",
  workspace: { id: "ws-1", name: "Lab", status: "ACTIVE", deletedAt: null },
  role: "owner" as const,
  membership: { id: "m-1", workspaceId: "ws-1", userId: "u-1", role: "owner" as const, status: "ACTIVE" as const },
  writable: true,
  source: "session" as const
};

const params = Promise.resolve({ workspaceId: "ws-1", resourceId: "res-1" });

function post(handler: typeof POST_TASK, body: unknown) {
  return handler(
    new Request("http://localhost/api/w/ws-1/library/res-1/references", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }),
    { params }
  );
}

describe("L1a-08 reference API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveMock.mockResolvedValue({ context, error: null });
  });

  it("returns the access-filtered management data", async () => {
    const data = { references: { tasks: [], projects: [] }, availableTasks: [], availableProjects: [] };
    getMock.mockResolvedValue(data as never);
    const response = await GET(new Request("http://localhost"), { params });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(data);
    expect(getMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1"
    });
  });

  it("validates Task/Project payloads before calling the service", async () => {
    expect((await post(POST_TASK, {})).status).toBe(400);
    expect((await post(POST_TASK, { taskId: "" })).status).toBe(400);
    expect((await post(POST_PROJECT, { projectId: 1 })).status).toBe(400);
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(createProjectMock).not.toHaveBeenCalled();
  });

  it("returns 201 for a new reference and 200 for an idempotent existing one", async () => {
    createTaskMock
      .mockResolvedValueOnce({ created: true, reference: { referenceId: "ref-1" } } as never)
      .mockResolvedValueOnce({ created: false, reference: { referenceId: "ref-1" } } as never);
    let response = await post(POST_TASK, { taskId: "task-1" });
    expect(response.status).toBe(201);
    response = await post(POST_TASK, { taskId: "task-1" });
    expect(response.status).toBe(200);
    expect(createTaskMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      targetId: "task-1"
    });
  });

  it("maps Task/Project authorization and archive errors", async () => {
    createTaskMock.mockRejectedValueOnce(
      new LibraryReferenceError(403, "FORBIDDEN", "Only a task editor may manage references.")
    );
    let response = await post(POST_TASK, { taskId: "task-1" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Only a task editor may manage references.",
      code: "FORBIDDEN"
    });

    createProjectMock.mockRejectedValueOnce(
      new LibraryReferenceError(409, "PROJECT_ARCHIVED", "Archived projects are read-only.")
    );
    response = await post(POST_PROJECT, { projectId: "project-1" });
    expect(response.status).toBe(409);
  });

  it("dispatches removals with the server identity", async () => {
    removeTaskMock.mockResolvedValue({ removed: true } as never);
    removeProjectMock.mockResolvedValue({ removed: false } as never);

    let response = await DELETE_TASK(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId: "ws-1", resourceId: "res-1", taskId: "task-1" })
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: true });
    expect(removeTaskMock).toHaveBeenCalledWith({
      userId: "u-1",
      workspaceId: "ws-1",
      resourceId: "res-1",
      targetId: "task-1"
    });

    response = await DELETE_PROJECT(new Request("http://localhost"), {
      params: Promise.resolve({ workspaceId: "ws-1", resourceId: "res-1", projectId: "project-1" })
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: false });
  });

  it("passes Workspace context failures through", async () => {
    resolveMock.mockResolvedValue({
      context: null,
      error: Response.json({ error: "Workspace not found" }, { status: 404 })
    });
    const response = await GET(new Request("http://localhost"), { params });
    expect(response.status).toBe(404);
    expect(getMock).not.toHaveBeenCalled();
  });
});
