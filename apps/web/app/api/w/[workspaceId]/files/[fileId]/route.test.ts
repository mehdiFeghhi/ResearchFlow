import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, resolveApiWorkspace, canMutatePaperForUser, deletePrivatePdf } = vi.hoisted(() => {
  const prismaMock = {
    paperFile: { findFirst: vi.fn(), deleteMany: vi.fn() },
    paperFileExtract: { deleteMany: vi.fn() },
    $transaction: vi.fn()
  };
  return {
    prismaMock,
    resolveApiWorkspace: vi.fn(),
    canMutatePaperForUser: vi.fn(),
    deletePrivatePdf: vi.fn()
  };
});

vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));
vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace }));
vi.mock("@/lib/paper-access", () => ({ canMutatePaperForUser }));
vi.mock("@/lib/private-storage", () => ({ deletePrivatePdf }));

const { DELETE } = await import("./route");
const callDelete = () =>
  DELETE(new Request("http://localhost/api/w/w1/files/f1", { method: "DELETE" }), {
    params: Promise.resolve({ workspaceId: "w1", fileId: "f1" })
  });

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  resolveApiWorkspace.mockResolvedValue({
    context: { role: "owner", user: { id: "u1" } }
  });
  canMutatePaperForUser.mockResolvedValue(true);
  prismaMock.paperFile.findFirst.mockResolvedValue({
    id: "f1",
    paperId: "p1",
    ownerWorkspaceId: "w1",
    objectKey: "workspaces/w1/papers/p1/files/old.pdf"
  });
  prismaMock.paperFile.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.paperFileExtract.deleteMany.mockResolvedValue({ count: 1 });
  prismaMock.$transaction.mockImplementation(
    async (callback: (tx: typeof prismaMock) => Promise<unknown>) => callback(prismaMock)
  );
  deletePrivatePdf.mockResolvedValue(undefined);
});

describe("DELETE /api/w/[workspaceId]/files/[fileId]", () => {
  it("removes metadata only and retains the physical object", async () => {
    const response = await callDelete();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(prismaMock.paperFile.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "f1",
        ownerWorkspaceId: "w1",
        paperId: "p1",
        objectKey: "workspaces/w1/papers/p1/files/old.pdf"
      }
    });
    expect(prismaMock.paperFileExtract.deleteMany).toHaveBeenCalledWith({
      where: { ownerWorkspaceId: "w1", paperId: "p1" }
    });
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("keeps metadata and bytes when DocumentVersion still references the file", async () => {
    const restriction = Object.assign(new Error("Foreign key constraint failed"), {
      code: "P2003"
    });
    prismaMock.$transaction.mockRejectedValue(restriction);

    const response = await callDelete();

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "File is still referenced" });
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete bytes when the metadata transaction fails", async () => {
    prismaMock.$transaction.mockRejectedValue(new Error("database unavailable"));

    await expect(callDelete()).rejects.toThrow("database unavailable");
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete a shared object while another metadata reference remains", async () => {
    const sharedKey = "workspaces/w1/papers/p1/files/shared.pdf";
    const rows = new Map([
      ["f1", { id: "f1", objectKey: sharedKey }],
      ["f2", { id: "f2", objectKey: sharedKey }]
    ]);
    const transactionStarted = deferred();
    const releaseTransaction = deferred();

    prismaMock.paperFile.findFirst.mockResolvedValue({
      id: "f1",
      paperId: "p1",
      ownerWorkspaceId: "w1",
      objectKey: sharedKey
    });
    prismaMock.paperFile.deleteMany.mockImplementation(
      async ({ where }: { where: { id: string } }) => ({
        count: rows.delete(where.id) ? 1 : 0
      })
    );
    prismaMock.$transaction.mockImplementation(
      async (callback: (tx: typeof prismaMock) => Promise<unknown>) => {
        transactionStarted.resolve();
        await releaseTransaction.promise;
        return callback(prismaMock);
      }
    );

    const deletion = callDelete();
    await transactionStarted.promise;
    // The second reference is already present and must survive the deletion.
    expect(rows.has("f2")).toBe(true);
    releaseTransaction.resolve();

    const response = await deletion;
    expect(response.status).toBe(200);
    expect(rows.has("f1")).toBe(false);
    expect(rows.get("f2")?.objectKey).toBe(sharedKey);
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not invalidate a successful concurrent replacement", async () => {
    const rows = new Map([
      ["f1", { id: "f1", objectKey: "workspaces/w1/papers/p1/files/old.pdf" }]
    ]);
    const transactionStarted = deferred();
    const releaseTransaction = deferred();

    prismaMock.paperFile.deleteMany.mockImplementation(
      async ({ where }: { where: { id: string } }) => ({
        count: rows.delete(where.id) ? 1 : 0
      })
    );
    prismaMock.$transaction.mockImplementation(
      async (callback: (tx: typeof prismaMock) => Promise<unknown>) => {
        transactionStarted.resolve();
        await releaseTransaction.promise;
        return callback(prismaMock);
      }
    );

    const deletion = callDelete();
    await transactionStarted.promise;
    // Model a successful replacement that publishes its new metadata while the
    // old-file deletion is in flight.
    rows.set("f-new", {
      id: "f-new",
      objectKey: "workspaces/w1/papers/p1/files/new.pdf"
    });
    releaseTransaction.resolve();

    const response = await deletion;
    expect(response.status).toBe(200);
    expect(rows.has("f1")).toBe(false);
    expect(rows.get("f-new")?.objectKey).toBe(
      "workspaces/w1/papers/p1/files/new.pdf"
    );
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete or mutate anything for a cross-Workspace id", async () => {
    prismaMock.paperFile.findFirst.mockResolvedValue(null);

    const response = await callDelete();

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "File not found" });
    expect(canMutatePaperForUser).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.paperFile.deleteMany).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });

  it("does not delete bytes for a caller without file-management permission", async () => {
    resolveApiWorkspace.mockResolvedValue({
      context: { role: "member", user: { id: "u1" } }
    });

    const response = await callDelete();

    expect(response.status).toBe(403);
    expect(prismaMock.paperFile.findFirst).not.toHaveBeenCalled();
    expect(deletePrivatePdf).not.toHaveBeenCalled();
  });
});
