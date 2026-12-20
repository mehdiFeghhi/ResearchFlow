import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createInvitation, hashInvitationToken } from "@/lib/invitations";

/**
 * Real-PostgreSQL concurrency/lifecycle tests for Admin invitation uniqueness.
 * Skipped unless ADMIN_QA_TEST_DATABASE_URL points at a disposable database
 * whose name contains "test". Never runs against the primary application DB.
 */
const databaseUrl = process.env.ADMIN_QA_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(`Refusing to run invitation concurrency tests against "${databaseName}": database name must contain "test"`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("ADMIN_QA_TEST_DATABASE_URL must not be the same as DATABASE_URL");
  }
}
if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `admin-inv-${Date.now()}`;
const workspaceId = `${run}-ws`;
const actor = { id: `${run}-admin`, name: "Admin QA Actor" };
let clients: PrismaClient[] = [];

function client(index: number): PrismaClient {
  return clients[index % clients.length]!;
}

async function pendingCount(email: string) {
  const db = clients[0]!;
  return db.invitation.count({
    where: { workspaceId, email, acceptedAt: null, revokedAt: null }
  });
}

async function rowsFor(email: string) {
  return clients[0]!.invitation.findMany({
    where: { workspaceId, email },
    orderBy: { createdAt: "asc" }
  });
}

describeDb("Admin invitation concurrency and active-token uniqueness (PostgreSQL)", () => {
  beforeAll(async () => {
    clients = Array.from(
      { length: 4 },
      () => new PrismaClient({ datasources: { db: { url: databaseUrl! } } })
    );
    const db = clients[0]!;
    await db.user.create({
      data: { id: actor.id, email: `${actor.id}@example.test`, name: actor.name, passwordHash: "test" }
    });
    await db.workspace.create({
      data: { id: workspaceId, name: `Admin Invitation Concurrency ${run}`, createdById: actor.id }
    });
  });

  afterAll(async () => {
    if (!clients.length) return;
    await clients[0]!.workspace.deleteMany({ where: { id: workspaceId } });
    await clients[0]!.user.deleteMany({ where: { id: actor.id } });
    await Promise.all(clients.map((c) => c.$disconnect().catch(() => undefined)));
    clients = [];
  });

  it("allows exactly one pending token under simultaneous create requests", async () => {
    const email = `race-${run}@example.test`;
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        createInvitation(
          { workspace, actor, email, role: index % 2 === 0 ? "member" : "admin" },
          { db: client(index) }
        )
      )
    );
    expect(new Set(results.map((row) => row.id)).size).toBe(8);
    expect(await pendingCount(email)).toBe(1);
    const rows = await rowsFor(email);
    expect(rows).toHaveLength(8);
    expect(rows.filter((row) => row.revokedAt === null)).toHaveLength(1);
    expect(rows.filter((row) => row.revokedAt !== null)).toHaveLength(7);
    // Every issued token hash is persisted; the single surviving token is active.
    for (const result of results) {
      const row = rows.find((candidate) => candidate.tokenHash === hashInvitationToken(result.token));
      expect(row).toBeDefined();
    }
  });

  it("enforces active uniqueness with a database partial unique index", async () => {
    const email = `index-${run}@example.test`;
    const db = clients[0]!;
    const expiresAt = new Date(Date.now() + 60_000);
    await db.invitation.create({
      data: {
        workspaceId, email, role: "member", tokenHash: `${run}-index-1`, expiresAt, invitedById: actor.id
      }
    });
    await expect(
      db.invitation.create({
        data: {
          workspaceId, email, role: "member", tokenHash: `${run}-index-2`, expiresAt, invitedById: actor.id
        }
      })
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("revokes an existing pending invitation before creating the next", async () => {
    const email = `existing-${run}@example.test`;
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    const first = await createInvitation({ workspace, actor, email, role: "member" }, { db: client(0) });
    const second = await createInvitation({ workspace, actor, email, role: "admin" }, { db: client(1) });
    const rows = await rowsFor(email);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === first.id)?.revokedAt).not.toBeNull();
    expect(rows.find((row) => row.id === second.id)?.revokedAt).toBeNull();
    expect(await pendingCount(email)).toBe(1);
  });

  it("replaces an expired unrevoked invitation and leaves one pending row", async () => {
    const email = `expired-${run}@example.test`;
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    const old = await createInvitation({ workspace, actor, email, role: "member" }, { db: client(0) });
    await clients[0]!.invitation.update({
      where: { id: old.id },
      data: { expiresAt: new Date(Date.now() - 60_000) }
    });
    expect(await pendingCount(email)).toBe(1);
    const fresh = await createInvitation({ workspace, actor, email, role: "member" }, { db: client(2) });
    const rows = await rowsFor(email);
    expect(rows.find((row) => row.id === old.id)?.revokedAt).not.toBeNull();
    expect(rows.find((row) => row.id === fresh.id)?.revokedAt).toBeNull();
    expect(await pendingCount(email)).toBe(1);
  });

  it("creates a new pending token after an earlier invitation was explicitly revoked", async () => {
    const email = `revoked-${run}@example.test`;
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    const old = await createInvitation({ workspace, actor, email, role: "member" }, { db: client(0) });
    await clients[0]!.invitation.update({
      where: { id: old.id },
      data: { revokedAt: new Date() }
    });
    expect(await pendingCount(email)).toBe(0);
    const fresh = await createInvitation({ workspace, actor, email, role: "admin" }, { db: client(3) });
    expect(fresh.id).not.toBe(old.id);
    expect(await pendingCount(email)).toBe(1);
  });

  it("keeps different email/workspace pairs independent under concurrent writes", async () => {
    const emails = [
      `independent-a-${run}@example.test`,
      `independent-b-${run}@example.test`,
      `independent-c-${run}@example.test`
    ];
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    await Promise.all(
      emails.map((email, index) =>
        createInvitation({ workspace, actor, email, role: "member" }, { db: client(index) })
      )
    );
    for (const email of emails) expect(await pendingCount(email)).toBe(1);
  });

  it("handles a concurrent retry after a prior attempt without duplicate active rows", async () => {
    const email = `retry-${run}@example.test`;
    const workspace = { id: workspaceId, name: "Admin Invitation Concurrency", status: "ACTIVE" as const, deletedAt: null };
    const firstAttempt = createInvitation({ workspace, actor, email, role: "member" }, { db: client(0) });
    const secondAttempt = createInvitation({ workspace, actor, email, role: "member" }, { db: client(1) });
    const [first, second] = await Promise.all([firstAttempt, secondAttempt]);
    expect(first.id).not.toBe(second.id);
    expect(await pendingCount(email)).toBe(1);
    expect((await rowsFor(email)).length).toBe(2);
  });
});
