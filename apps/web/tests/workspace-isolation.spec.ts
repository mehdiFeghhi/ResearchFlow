import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P1-T09 — focused end-to-end validation of Workspace isolation.
 *
 * These scenarios are deliberately API-level (`page.request`) rather than UI
 * cosmetic checks: every assertion below is about tenant boundaries, role
 * enforcement or lifecycle state. Each test re-authenticates in a fresh browser
 * context, so cookies cannot leak between scenarios. Fixtures are seeded with
 * direct Prisma writes using unique IDs, matching the pattern of the existing
 * Playwright suites (no existing test is modified or weakened here).
 */

const password = "workspace-isolation-e2e-password";
const run = randomUUID().slice(0, 8);

let userAId: string; // owner of wsA and wsB, non-member of wsC
let userBId: string; // plain member of wsA
let outsiderId: string; // owner of wsC
let visitorId: string; // zero workspaces
let soloOwnerId: string; // sole owner of wsSolo
let wsA: string;
let wsB: string;
let wsC: string;
let wsArchive: string;
let wsSolo: string;
let paperA: string; // saved in wsA, has a live proxy target
let paperB: string; // saved in wsB
let legacyPaper: string; // saved in wsA, carries a legacy PUBLIC blob URL only
const createdWorkspaceIds: string[] = [];

const emailA = `p1iso-a-${run}@example.com`;
const emailB = `p1iso-b-${run}@example.com`;
const outsiderEmail = `p1iso-outsider-${run}@example.com`;
const visitorEmail = `p1iso-visitor-${run}@example.com`;
const soloEmail = `p1iso-solo-${run}@example.com`;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const namePrefix = `P1ISO ${run}`;

  // wsA + wsB both owned by userA -> genuine multi-workspace membership.
  const a = await prisma.user.create({
    data: {
      email: emailA,
      name: `${namePrefix} A`,
      passwordHash: hash,
      memberships: {
        create: [
          { role: "owner", workspace: { create: { name: `${namePrefix} A` } } },
          { role: "owner", workspace: { create: { name: `${namePrefix} B` } } }
        ]
      }
    },
    include: { memberships: true }
  });
  userAId = a.id;
  const byName = new Map(a.memberships.map((m) => [m.workspaceId, m]));
  // Order is not guaranteed; resolve by workspace name via a single query.
  const wsRows = await prisma.workspace.findMany({
    where: { id: { in: [...byName.keys()] } },
    select: { id: true, name: true }
  });
  wsA = wsRows.find((w) => w.name === `${namePrefix} A`)!.id;
  wsB = wsRows.find((w) => w.name === `${namePrefix} B`)!.id;

  const b = await prisma.user.create({
    data: {
      email: emailB,
      name: `${namePrefix} B`,
      passwordHash: hash,
      memberships: { create: { role: "member", workspaceId: wsA } }
    }
  });
  userBId = b.id;

  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: `${namePrefix} outsider`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `${namePrefix} outsider` } } }
      }
    },
    include: { memberships: true }
  });
  outsiderId = outsider.id;
  wsC = outsider.memberships[0]!.workspaceId;

  // A user with zero workspaces: exercises D-01 visitor creation.
  const visitor = await prisma.user.create({
    data: { email: visitorEmail, name: `${namePrefix} visitor`, passwordHash: hash }
  });
  visitorId = visitor.id;

  // A sole owner: exercises the >=1 active OWNER invariant.
  const solo = await prisma.user.create({
    data: {
      email: soloEmail,
      name: `${namePrefix} solo`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `${namePrefix} solo` } } }
      }
    },
    include: { memberships: true }
  });
  soloOwnerId = solo.id;
  wsSolo = solo.memberships[0]!.workspaceId;

  // Dedicated workspace for the archiving scenario (kept separate so it cannot
  // affect any other scenario in this file).
  const archive = await prisma.workspace.create({ data: { name: `${namePrefix} archive` } });
  wsArchive = archive.id;
  await prisma.workspaceMembership.create({ data: { workspaceId: wsArchive, userId: userAId, role: "owner" } });
  await prisma.workspaceMembership.create({ data: { workspaceId: wsArchive, userId: userBId, role: "member" } });

  const savedA = await prisma.paper.create({
    data: {
      title: `${namePrefix} paper A`,
      authors: ["P1ISO"],
      source: "manual",
      pdfUrl: "https://example.invalid/paper-a.pdf", // live proxy fallback -> 307
      workspacePapers: { create: { workspaceId: wsA, importedById: userAId } }
    }
  });
  paperA = savedA.id;
  // The private-file route authorizes through the canonical Library resource,
  // not only the WorkspacePaper join. Without this row the fixture would be
  // denied before storage is reached and the test would not exercise the
  // private-PDF path it describes.
  await prisma.libraryResource.create({
    data: {
      workspaceId: wsA,
      paperId: paperA,
      category: "PAPER",
      title: savedA.title,
      ownerId: userAId,
      ownerNameSnapshot: "P1ISO A",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });

  const savedB = await prisma.paper.create({
    data: {
      title: `${namePrefix} paper B`,
      authors: ["P1ISO"],
      source: "manual",
      pdfUrl: "https://example.invalid/paper-b.pdf",
      workspacePapers: { create: { workspaceId: wsB, importedById: userAId } }
    }
  });
  paperB = savedB.id;
  await prisma.libraryResource.create({
    data: {
      workspaceId: wsB,
      paperId: paperB,
      category: "PAPER",
      title: savedB.title,
      ownerId: userAId,
      ownerNameSnapshot: "P1ISO A",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });

  // A persisted legacy public URL must never be fetched as a byte source.
  const legacy = await prisma.paper.create({
    data: {
      title: `${namePrefix} legacy`,
      authors: ["P1ISO"],
      source: "manual",
      blobUrl: `https://blob.example.invalid/${run}/legacy.pdf`,
      workspacePapers: {
        create: { workspaceId: wsA, importedById: userAId, blobUrl: `https://blob.example.invalid/${run}/legacy.pdf` }
      }
    }
  });
  legacyPaper = legacy.id;
});

test.afterAll(async () => {
  for (const id of createdWorkspaceIds) {
    await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [wsA, wsB, wsC, wsArchive, wsSolo]) {
    if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [userAId, userBId, outsiderId, visitorId, soloOwnerId]) {
    if (id) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: Page, email: string, landing: RegExp = /\/(today)?$/): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(landing);
}

async function switchTo(request: APIRequestContext, workspaceId: string): Promise<void> {
  const response = await request.post("/api/workspaces/switch", { data: { workspaceId } });
  expect(response.status(), `switch to ${workspaceId}`).toBe(200);
}

// ---------------------------------------------------------------------------
// 1. Workspace creation (D-01: any authenticated user, including zero-workspace
//    visitors). This is the only scenario that writes a new workspace.
// ---------------------------------------------------------------------------
test("an authenticated visitor with zero workspaces can create one", async ({ page }) => {
  // A zero-workspace user is routed to onboarding, not the dashboard.
  await signIn(page, visitorEmail, /\/onboarding$/);
  const slug = `p1iso-created-${run}`;
  const response = await page.request.post("/api/workspaces", {
    data: { name: `${run} created`, slug }
  });
  expect(response.status()).toBe(201);
  const body = await response.json();
  expect(body.membership.role).toBe("owner");

  const created = await prisma.workspace.findUnique({
    where: { id: body.workspace.id },
    include: { memberships: true }
  });
  expect(created?.memberships).toEqual([
    expect.objectContaining({ userId: visitorId, role: "owner", status: "ACTIVE" })
  ]);
  createdWorkspaceIds.push(body.workspace.id);
});

// ---------------------------------------------------------------------------
// 2 + 3. Multi-Workspace membership and switching. One user owns two
// workspaces; switching the signed default changes which bytes are reachable.
// ---------------------------------------------------------------------------
test("a member of two workspaces sees both and switching changes file access", async ({ page }) => {
  await signIn(page, emailA);

  const list = await page.request.get("/api/workspaces");
  expect(list.status()).toBe(200);
  const listed = await list.json();
  const ids = (listed.workspaces as Array<{ id: string }>).map((w) => w.id);
  expect(ids).toContain(wsA);
  expect(ids).toContain(wsB);
  expect(ids).not.toContain(wsC);

  // Switch to wsB, then confirm wsA's paper is no longer reachable at all.
  await switchTo(page.request, wsB);
  const afterSwitch = await page.request.get("/api/workspaces");
  expect((await afterSwitch.json()).defaultWorkspaceId).toBe(wsB);
  const denied = await page.request.get(`/api/papers/${paperA}/file`, { maxRedirects: 0 });
  expect(denied.status(), "wsA paper after switching to wsB").toBe(404);

  // Switch back: the same paper becomes reachable again.
  await switchTo(page.request, wsA);
  const allowed = await page.request.get(`/api/papers/${paperA}/file`, { maxRedirects: 0 });
  expect(allowed.status(), "wsA paper after switching back").toBe(307);
  expect(allowed.headers()["cache-control"]).toContain("no-store");
});

test("switching to a workspace the user does not belong to is rejected", async ({ page }) => {
  await signIn(page, emailA);
  const response = await page.request.post("/api/workspaces/switch", { data: { workspaceId: wsC } });
  expect(response.status()).toBe(404);
});

// ---------------------------------------------------------------------------
// 4. Invitation acceptance. The UI flow is already covered end-to-end in
//    invite-accept.spec.ts; this adds the API-level lifecycle assertion that
//    an owner can issue an invitation scoped to their own workspace only.
// ---------------------------------------------------------------------------
test("an owner can issue a workspace-scoped invitation", async ({ page }) => {
  await signIn(page, emailA);
  await switchTo(page.request, wsA);
  const invited = `p1iso-invited-${run}@example.com`;
  // This legacy route consumes form data and redirects back to the members page.
  const issued = await page.request.post("/api/members/invitations", {
    multipart: { email: invited, role: "member" },
    maxRedirects: 0
  });
  expect([302, 303, 307, 308]).toContain(issued.status());

  const stored = await prisma.invitation.findFirst({ where: { workspaceId: wsA, email: invited } });
  expect(stored).not.toBeNull();
  await prisma.invitation.deleteMany({ where: { id: stored!.id } });
});

// ---------------------------------------------------------------------------
// 5. Role enforcement.
// ---------------------------------------------------------------------------
test("a plain member cannot list members or read the audit log", async ({ page }) => {
  await signIn(page, emailB);

  const members = await page.request.get(`/api/w/${wsA}/members`);
  expect(members.status()).toBe(403);
  const audit = await page.request.get(`/api/w/${wsA}/audit`);
  expect(audit.status()).toBe(403);
  const roleChange = await page.request.patch(`/api/w/${wsA}/members/${userBId}`, {
    data: { role: "admin" }
  });
  expect(roleChange.status()).toBe(403);
});

test("an owner can read the audit log of their own workspace", async ({ page }) => {
  await signIn(page, emailA);
  await switchTo(page.request, wsA);
  const audit = await page.request.get(`/api/w/${wsA}/audit`);
  expect(audit.status()).toBe(200);
  const body = await audit.json();
  expect(Array.isArray(body.events ?? body.auditEvents ?? body)).toBe(true);
});

// ---------------------------------------------------------------------------
// 6. Cross-Workspace API access denial (404, never 403 — do not reveal the
//    existence of another tenant).
// ---------------------------------------------------------------------------
test("cross-workspace reads return 404 for non-members", async ({ page }) => {
  await signIn(page, emailA);
  await switchTo(page.request, wsA);
  for (const path of [`/api/w/${wsC}/members`, `/api/w/${wsC}/audit`]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(404);
  }
});

test("an outsider cannot read or fetch another workspace's paper", async ({ page }) => {
  await signIn(page, outsiderEmail);
  const file = await page.request.get(`/api/papers/${paperA}/file`, { maxRedirects: 0 });
  expect(file.status()).toBe(404);
  const meta = await page.request.get(`/api/w/${wsA}/members`);
  expect(meta.status()).toBe(404);
});

// ---------------------------------------------------------------------------
// 7. Private PDF access + legacy public URL rejection.
// ---------------------------------------------------------------------------
test("a workspace member can reach its private PDF; a legacy public URL is never used", async ({ page }) => {
  await signIn(page, emailB); // plain member of wsA, not an owner

  const ok = await page.request.get(`/api/papers/${paperA}/file`, { maxRedirects: 0 });
  expect(ok.status()).toBe(307);
  expect(ok.headers()["location"]).toMatch(/^\/api\/papers\//);

  // The legacy http(s) reference on this paper must not produce bytes.
  const legacyResponse = await page.request.get(`/api/papers/${legacyPaper}/file`, { maxRedirects: 0 });
  expect(legacyResponse.status()).toBe(404);
});

// ---------------------------------------------------------------------------
// 8. Archived Workspace read-only behavior.
// ---------------------------------------------------------------------------
test("an archived workspace is readable but rejects every mutation", async ({ page }) => {
  await signIn(page, emailA);

  const archive = await page.request.patch(`/api/w/${wsArchive}`, { data: { status: "ARCHIVED" } });
  expect(archive.status()).toBe(200);
  expect((await archive.json()).workspace.status).toBe("ARCHIVED");

  const read = await page.request.get(`/api/w/${wsArchive}`);
  expect(read.status()).toBe(200);
  const readBody = await read.json();
  expect(readBody.writable).toBe(false);

  const rename = await page.request.patch(`/api/w/${wsArchive}`, { data: { name: `${run} blocked` } });
  expect(rename.status()).toBe(403);
  const removeMember = await page.request.delete(`/api/w/${wsArchive}/members/${userBId}`);
  expect(removeMember.status()).toBe(403);

  // Restore directly so afterAll cleanup is not fighting an archived state.
  await prisma.workspace.update({ where: { id: wsArchive }, data: { status: "ACTIVE" } });
});

test("an owner can unarchive an archived workspace", async ({ page }) => {
  await signIn(page, emailA);

  const archive = await page.request.patch(`/api/w/${wsArchive}`, { data: { status: "ARCHIVED" } });
  expect(archive.status()).toBe(200);

  const unarchive = await page.request.patch(`/api/w/${wsArchive}`, { data: { status: "ACTIVE" } });
  expect(unarchive.status()).toBe(200);
  expect((await unarchive.json()).workspace.status).toBe("ACTIVE");
});

// ---------------------------------------------------------------------------
// 9. Last OWNER protection.
// ---------------------------------------------------------------------------
test("the last active owner cannot be demoted or removed", async ({ page }) => {
  await signIn(page, soloEmail);

  const demote = await page.request.patch(`/api/w/${wsSolo}/members/${soloOwnerId}`, {
    data: { role: "member" }
  });
  expect(demote.status()).toBe(403);
  expect((await demote.json()).code).toBe("LAST_OWNER");

  const remove = await page.request.delete(`/api/w/${wsSolo}/members/${soloOwnerId}`);
  expect(remove.status()).toBe(403);
  expect((await remove.json()).code).toBe("LAST_OWNER");
});
