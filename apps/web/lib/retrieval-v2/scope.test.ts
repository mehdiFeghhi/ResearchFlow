import { describe, expect, it, vi } from "vitest";
import { revalidateReadablePaperIds, type RetrievalV2Db } from "./scope";

type MembershipState = {
  id: string;
  workspaceId: string;
  userId: string;
  role: string;
  status: string;
  workspace: { id: string; status: string; deletedAt: Date | null };
};

type Resource = {
  id: string;
  workspaceId: string;
  paperId: string;
  accessScope: string;
  state: string;
  ownerId: string | null;
};

function fakeDb(input: {
  membership: MembershipState | null;
  resources: Resource[];
  visible?: Array<string | { paperId: string; state: string; projectId?: string | null }>;
}) {
  return {
    workspaceMembership: {
      findUnique: vi.fn(async () => input.membership)
    },
    libraryResource: {
      findMany: vi.fn(async () => input.resources)
    },
    workspacePaper: {
      findMany: vi.fn(async () =>
        (input.visible ?? []).map((entry) =>
          typeof entry === "string" ? { paperId: entry, state: "visible" } : entry
        )
      )
    }
  } as unknown as RetrievalV2Db;
}

function membership(overrides: Partial<MembershipState> = {}): MembershipState {
  return {
    id: "m-1",
    workspaceId: "ws-1",
    userId: "user-1",
    role: "member",
    status: "ACTIVE",
    workspace: { id: "ws-1", status: "ACTIVE", deletedAt: null },
    ...overrides
  };
}

function resource(overrides: Partial<Resource> = {}): Resource {
  return {
    id: "r-1",
    workspaceId: "ws-1",
    paperId: "paper-1",
    accessScope: "WORKSPACE",
    state: "ACTIVE",
    ownerId: "user-1",
    ...overrides
  };
}

const INPUT = {
  workspaceId: "ws-1",
  viewerId: "user-1",
  scope: "workspace" as const,
  paperIds: ["paper-1"]
};

describe("final authorization revalidation", () => {
  it("re-reads membership and drops results when it was disabled during retrieval", async () => {
    const db = fakeDb({
      membership: membership({ status: "DISABLED" }),
      resources: [resource()],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, db)).resolves.toEqual(new Set());
  });

  it("drops results when membership was removed during retrieval", async () => {
    const db = fakeDb({ membership: null, resources: [resource()], visible: ["paper-1"] });
    await expect(revalidateReadablePaperIds(INPUT, db)).resolves.toEqual(new Set());
  });

  it("drops results when the Workspace was deleted during retrieval", async () => {
    const db = fakeDb({
      membership: membership({
        workspace: { id: "ws-1", status: "ACTIVE", deletedAt: new Date() }
      }),
      resources: [resource()],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, db)).resolves.toEqual(new Set());
  });

  it("preserves the approved archived-Workspace read policy", async () => {
    const db = fakeDb({
      membership: membership({
        workspace: { id: "ws-1", status: "ARCHIVED", deletedAt: null }
      }),
      resources: [resource({ state: "ARCHIVED" })],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds({ ...INPUT, scope: "paper" }, db)).resolves.toEqual(
      new Set(["paper-1"])
    );
  });

  it("keeps PRIVATE owner-only with no OWNER/ADMIN override", async () => {
    const nonOwner = fakeDb({
      membership: membership({ role: "owner" }),
      resources: [resource({ accessScope: "PRIVATE", ownerId: "someone-else" })],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, nonOwner)).resolves.toEqual(new Set());

    const owner = fakeDb({
      membership: membership(),
      resources: [resource({ accessScope: "PRIVATE", ownerId: "user-1" })],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, owner)).resolves.toEqual(
      new Set(["paper-1"])
    );
  });

  it("fails TASK_PARTICIPANTS closed and ignores foreign Workspace rows", async () => {
    const task = fakeDb({
      membership: membership(),
      resources: [resource({ accessScope: "TASK_PARTICIPANTS" })],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, task)).resolves.toEqual(new Set());

    const foreign = fakeDb({
      membership: membership(),
      resources: [resource({ workspaceId: "ws-2" })],
      visible: ["paper-1"]
    });
    await expect(revalidateReadablePaperIds(INPUT, foreign)).resolves.toEqual(new Set());
  });

  it("requires list-scope visibility but allows direct archived paper reads", async () => {
    const archivedLink = fakeDb({
      membership: membership(),
      resources: [resource({ state: "ARCHIVED" })],
      visible: [{ paperId: "paper-1", state: "archived" }]
    });
    await expect(revalidateReadablePaperIds(INPUT, archivedLink)).resolves.toEqual(new Set());
    await expect(
      revalidateReadablePaperIds({ ...INPUT, scope: "paper" }, archivedLink)
    ).resolves.toEqual(new Set(["paper-1"]));
  });

  it("drops a direct paper result when the WorkspacePaper link was removed", async () => {
    const removed = fakeDb({
      membership: membership(),
      resources: [resource()],
      visible: []
    });
    await expect(
      revalidateReadablePaperIds({ ...INPUT, scope: "paper" }, removed)
    ).resolves.toEqual(new Set());
  });

  it("rejects a project-scope paper moved out of the requested project during retrieval", async () => {
    const moved = fakeDb({
      membership: membership(),
      resources: [resource()],
      visible: [{ paperId: "paper-1", state: "visible", projectId: "other-project" }]
    });
    await expect(
      revalidateReadablePaperIds(
        { ...INPUT, scope: "project", scopeId: "project-1" },
        moved
      )
    ).resolves.toEqual(new Set());

    const stillFiled = fakeDb({
      membership: membership(),
      resources: [resource()],
      visible: [{ paperId: "paper-1", state: "visible", projectId: "project-1" }]
    });
    await expect(
      revalidateReadablePaperIds(
        { ...INPUT, scope: "project", scopeId: "project-1" },
        stillFiled
      )
    ).resolves.toEqual(new Set(["paper-1"]));
  });
});
