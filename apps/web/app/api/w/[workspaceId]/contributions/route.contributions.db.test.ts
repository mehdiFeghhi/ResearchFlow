import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

/**
 * P3-T06 — real-database contribution view tests.
 *
 * Only the session and the Prisma singleton are replaced; all visibility,
 * tenancy, topic-subtree, pagination and aggregation behavior runs against a
 * disposable PostgreSQL database with real Prisma queries.
 *
 *   createdb paper_viewer_p3t06_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T06_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run \
 *     'app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts'
 */
const databaseUrl = process.env.P3_T06_TEST_DATABASE_URL;

if (databaseUrl) {
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|p3_t06/i.test(databaseName) || process.env.DATABASE_URL === databaseUrl) {
    throw new Error("P3_T06_TEST_DATABASE_URL must be a disposable test DB distinct from DATABASE_URL");
  }
}

const describeDb = databaseUrl ? describe : describe.skip;

const mocks = vi.hoisted(() => ({
  session: undefined as unknown as { userId: string; defaultWorkspaceId?: string } | null,
  client: undefined as unknown as PrismaClient
}));

vi.mock("@/lib/session", () => ({ getSessionPayload: async () => mocks.session }));
vi.mock("@paper-viewer/db", () => ({
  get prisma() {
    return mocks.client;
  }
}));

const { GET } = await import("./route");

const run = randomUUID().slice(0, 8);
const id = (kind: string) => `p3t06-${kind}-${run}`;
const WS = id("ws");
const WS_ARCHIVED = id("archived-ws");
const WS_OTHER = id("other-ws");
const OWNER = id("owner");
const MEMBER = id("member");
const OUTSIDER = id("outsider");
const ARCH_MEMBER = id("arch-member");
const P1 = id("paper-1");
const P2 = id("paper-2");
const PX = id("paper-other");
const P_ARCHIVED = id("paper-archived");
const T_ROOT = id("topic-root");
const T_CHILD = id("topic-child");
const T_ARCHIVED = id("topic-archived");
const T_P2 = id("topic-p2");
const A_WS = id("annotation-ws");
const A_PERSONAL_MEMBER = id("annotation-personal-member");
const A_PERSONAL_OWNER = id("annotation-personal-owner");
const A_P2 = id("annotation-p2");
const A_PX = id("annotation-other");
const A_ARCHIVED_PAPER = id("annotation-archived-paper");
const C_ROOT_P1 = id("comment-root-p1");
const C_REPLY_P1 = id("comment-reply-p1");
const C_PERSONAL_ROOT = id("comment-personal-root");
const C_PERSONAL_REPLY = id("comment-personal-reply");
const C_OWNER_PRIVATE_ROOT = id("comment-owner-private-root");
const C_ON_A_WS = id("comment-on-annotation-ws");
const C_REPLY_A_WS = id("comment-reply-annotation-ws");
const C_ROOT_P2 = id("comment-root-p2");
const C_PX = id("comment-other");

const position = { boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }, rects: [], pageNumber: 1 };
const old = (day: number) => new Date(Date.UTC(2024, 0, day, 12, 0, 0));

const paramsFor = (workspaceId: string) => ({ params: Promise.resolve({ workspaceId }) });

type ContributionBody = {
  items: Array<Record<string, unknown>>;
  nextCursor: string | null;
  limit: number;
};

async function getAs(
  userId: string | null,
  query = "",
  workspaceId = WS
): Promise<{ response: Response; body: ContributionBody | null }> {
  mocks.session = userId === null ? null : { userId, defaultWorkspaceId: workspaceId };
  const response = await GET(
    new Request(`http://localhost/api/w/${workspaceId}/contributions${query}`),
    paramsFor(workspaceId)
  );
  return {
    response,
    body: response.status === 200 ? ((await response.json()) as ContributionBody) : null
  };
}

const keys = (body: { items: Array<Record<string, unknown>> } | null) =>
  body?.items.map((item) => `${item.artifactType}:${item.id}`) ?? [];

describeDb("P3-T06 real PostgreSQL contribution view", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    db = new PrismaClient({ datasourceUrl: databaseUrl! });
    mocks.client = db;

    const workspaces = [
      { id: WS, name: "T06 active", status: "ACTIVE" as const },
      { id: WS_ARCHIVED, name: "T06 archived", status: "ARCHIVED" as const },
      { id: WS_OTHER, name: "T06 other", status: "ACTIVE" as const }
    ];
    for (const user of [
      { id: OWNER, name: "Workspace Owner" },
      { id: MEMBER, name: "Team Member" },
      { id: OUTSIDER, name: "Other Workspace User" },
      { id: ARCH_MEMBER, name: "Archived Member" }
    ]) {
      await db.user.upsert({
        where: { id: user.id },
        update: {},
        create: { id: user.id, email: `${user.id}@example.test`, name: user.name, passwordHash: "test" }
      });
    }
    for (const workspace of workspaces) {
      await db.workspace.upsert({
        where: { id: workspace.id },
        update: {},
        create: { ...workspace, createdById: OWNER }
      });
    }
    for (const membership of [
      { workspaceId: WS, userId: OWNER, role: "owner" as const },
      { workspaceId: WS, userId: MEMBER, role: "member" as const },
      { workspaceId: WS_OTHER, userId: OUTSIDER, role: "member" as const },
      { workspaceId: WS_ARCHIVED, userId: ARCH_MEMBER, role: "member" as const }
    ]) {
      await db.workspaceMembership.upsert({
        where: { workspaceId_userId: { workspaceId: membership.workspaceId, userId: membership.userId } },
        update: {},
        create: membership
      });
    }
    for (const paper of [
      { id: P1, title: "Primary Paper" },
      { id: P2, title: "Second Paper" },
      { id: PX, title: "Other Workspace Paper" },
      { id: P_ARCHIVED, title: "Archived Library Paper" }
    ]) {
      await db.paper.upsert({
        where: { id: paper.id },
        update: {},
        create: { ...paper, authors: [], source: `p3t06-${run}`, sourceId: paper.id }
      });
    }
    for (const wp of [
      { workspaceId: WS, paperId: P1, state: "visible" as const },
      { workspaceId: WS, paperId: P2, state: "visible" as const },
      { workspaceId: WS, paperId: P_ARCHIVED, state: "archived" as const },
      { workspaceId: WS_OTHER, paperId: PX, state: "visible" as const },
      { workspaceId: WS_ARCHIVED, paperId: P1, state: "visible" as const }
    ]) {
      await db.workspacePaper.upsert({
        where: { workspaceId_paperId: { workspaceId: wp.workspaceId, paperId: wp.paperId } },
        update: {},
        create: wp
      });
    }
    // L1a access composition: contribution visibility is intersected with the
    // LibraryResource catalog. Seed a WORKSPACE resource for every paper.
    await db.libraryResource.createMany({
      data: [
        { workspaceId: WS, paperId: P1, title: "Primary Paper", state: "ACTIVE" as const },
        { workspaceId: WS, paperId: P2, title: "Second Paper", state: "ACTIVE" as const },
        {
          workspaceId: WS,
          paperId: P_ARCHIVED,
          title: "Archived Library Paper",
          state: "ARCHIVED" as const,
          archivedAt: old(20)
        },
        { workspaceId: WS_OTHER, paperId: PX, title: "Other Workspace Paper", state: "ACTIVE" as const },
        { workspaceId: WS_ARCHIVED, paperId: P1, title: "Primary Paper", state: "ACTIVE" as const }
      ].map((resource) => ({
        ...resource,
        category: "PAPER" as const,
        ownerNameSnapshot: "P3-T06 fixture",
        accessScope: "WORKSPACE" as const
      })),
      skipDuplicates: true
    });
    for (const topic of [
      { id: T_ROOT, parentId: null, name: "Root", slug: `root-${run}`, archivedAt: null },
      { id: T_CHILD, parentId: T_ROOT, name: "Child", slug: `child-${run}`, archivedAt: null },
      { id: T_ARCHIVED, parentId: T_ROOT, name: "Archived", slug: `archived-${run}`, archivedAt: old(20) },
      { id: T_P2, parentId: null, name: "P2 Topic", slug: `p2-${run}`, archivedAt: null }
    ]) {
      await db.topic.upsert({
        where: { workspaceId_id: { workspaceId: WS, id: topic.id } },
        update: {},
        create: { ...topic, workspaceId: WS }
      });
    }
    for (const link of [
      { paperId: P1, topicId: T_ROOT },
      { paperId: P1, topicId: T_CHILD },
      { paperId: P1, topicId: T_ARCHIVED },
      { paperId: P2, topicId: T_P2 }
    ]) {
      await db.workspacePaperTopic.upsert({
        where: { workspaceId_paperId_topicId: { workspaceId: WS, paperId: link.paperId, topicId: link.topicId } },
        update: {},
        create: { workspaceId: WS, ...link }
      });
    }
    for (const annotation of [
      { id: A_WS, authorId: MEMBER, paperId: P1, visibility: "WORKSPACE" as const, day: 1, quoted: "SECRET-QUOTE-A" },
      { id: A_PERSONAL_MEMBER, authorId: MEMBER, paperId: P1, visibility: "PERSONAL" as const, day: 2, quoted: "SECRET-QUOTE-PM" },
      { id: A_PERSONAL_OWNER, authorId: OWNER, paperId: P1, visibility: "PERSONAL" as const, day: 3, quoted: "SECRET-QUOTE-PO" },
      { id: A_P2, authorId: OWNER, paperId: P2, visibility: "WORKSPACE" as const, day: 4, quoted: "SECRET-QUOTE-B" },
      { id: A_ARCHIVED_PAPER, authorId: MEMBER, paperId: P_ARCHIVED, visibility: "WORKSPACE" as const, day: 5, quoted: "SECRET-QUOTE-AP" }
    ]) {
      await db.annotation.upsert({
        where: { id: annotation.id },
        update: {},
        create: {
          id: annotation.id,
          workspaceId: WS,
          paperId: annotation.paperId,
          authorId: annotation.authorId,
          visibility: annotation.visibility,
          type: "highlight",
          pageNumber: 1,
          position,
          quotedText: annotation.quoted,
          createdAt: old(annotation.day)
        }
      });
    }
    await db.annotation.create({
      data: {
        id: A_PX,
        workspaceId: WS_OTHER,
        paperId: PX,
        authorId: OUTSIDER,
        visibility: "WORKSPACE",
        type: "highlight",
        pageNumber: 1,
        position,
        createdAt: old(6)
      }
    });

    const comments: Array<{
      id: string; authorId: string; paperId: string; body: string;
      annotationId?: string; parentId?: string; day: number;
    }> = [
      { id: C_ROOT_P1, authorId: MEMBER, paperId: P1, body: "SECRET-BODY-ROOT", day: 11 },
      { id: C_REPLY_P1, authorId: OWNER, paperId: P1, body: "visible reply", parentId: C_ROOT_P1, day: 12 },
      { id: C_PERSONAL_ROOT, authorId: OWNER, paperId: P1, body: "SECRET-BODY-PERSONAL", annotationId: A_PERSONAL_MEMBER, day: 13 },
      { id: C_PERSONAL_REPLY, authorId: MEMBER, paperId: P1, body: "private reply", annotationId: A_PERSONAL_MEMBER, parentId: C_PERSONAL_ROOT, day: 14 },
      { id: C_OWNER_PRIVATE_ROOT, authorId: MEMBER, paperId: P1, body: "SECRET-BODY-OWNER-PRIVATE", annotationId: A_PERSONAL_OWNER, day: 15 },
      { id: C_ON_A_WS, authorId: OWNER, paperId: P1, body: "thread root", annotationId: A_WS, day: 16 },
      { id: C_REPLY_A_WS, authorId: MEMBER, paperId: P1, body: "thread reply", annotationId: A_WS, parentId: C_ON_A_WS, day: 17 },
      { id: C_ROOT_P2, authorId: OWNER, paperId: P2, body: "p2 thread", day: 18 },
      { id: C_PX, authorId: OUTSIDER, paperId: PX, body: "other workspace", day: 19 }
    ];
    for (const comment of comments) {
      await db.comment.upsert({
        where: { id: comment.id },
        update: {},
        create: {
          id: comment.id,
          workspaceId: comment.paperId === PX ? WS_OTHER : WS,
          paperId: comment.paperId,
          authorId: comment.authorId,
          body: comment.body,
          annotationId: comment.annotationId ?? null,
          parentId: comment.parentId ?? null,
          createdAt: old(comment.day)
        }
      });
    }
    await db.readingStateRecord.upsert({
      where: { workspaceId_paperId_userId: { workspaceId: WS, paperId: P1, userId: MEMBER } },
      update: {},
      create: { workspaceId: WS, paperId: P1, userId: MEMBER, state: "reading" }
    });
  });

  afterAll(async () => {
    if (!db) return;
    const workspaces = [WS, WS_OTHER, WS_ARCHIVED];
    await db.comment.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.annotation.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.readingStateRecord.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.workspacePaperTopic.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.topic.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.workspacePaper.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.workspaceMembership.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.activity.deleteMany({ where: { workspaceId: { in: workspaces } } });
    await db.workspace.deleteMany({ where: { id: { in: workspaces } } });
    await db.paper.deleteMany({ where: { id: { in: [P1, P2, PX, P_ARCHIVED] } } });
    await db.user.deleteMany({ where: { id: { in: [OWNER, MEMBER, OUTSIDER, ARCH_MEMBER] } } });
    await db.$disconnect();
  });

  describe("authorization", () => {
    it("rejects unauthenticated requests with 401", async () => {
      const { response } = await getAs(null);
      expect(response.status).toBe(401);
    });

    it.each([OUTSIDER, MEMBER])("returns 404 for a non-member of the workspace (%s)", async (userId) => {
      const ws = userId === MEMBER ? WS_OTHER : WS;
      const { response } = await getAs(userId, "", ws);
      expect(response.status).toBe(404);
    });

    it("allows members to read an archived workspace (read-only)", async () => {
      const { response, body } = await getAs(ARCH_MEMBER, "", WS_ARCHIVED);
      expect(response.status).toBe(200);
      expect(body).not.toBeNull();
    });

    it("accepts an authorized active member", async () => {
      const { response, body } = await getAs(MEMBER);
      expect(response.status).toBe(200);
      expect(body!.items.length).toBeGreaterThan(0);
    });
  });

  describe("SQL-level visibility", () => {
    it("shows WORKSPACE artifacts and the viewer's own PERSONAL artifact to a member", async () => {
      const { body } = await getAs(MEMBER);
      const found = keys(body);
      expect(found).toContain(`annotation:${A_WS}`);
      expect(found).toContain(`annotation:${A_PERSONAL_MEMBER}`);
      expect(found).toContain(`comment:${C_ROOT_P1}`);
      expect(found).toContain(`comment:${C_ON_A_WS}`);
      expect(found).not.toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(found).not.toContain(`comment:${C_OWNER_PRIVATE_ROOT}`);
    });

    it("applies the same predicate to an owner: no automatic personal access", async () => {
      const { body } = await getAs(OWNER);
      const found = keys(body);
      expect(found).toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(found).not.toContain(`annotation:${A_PERSONAL_MEMBER}`);
      expect(found).not.toContain(`comment:${C_PERSONAL_ROOT}`);
    });

    it("never returns personal reading state or content fields", async () => {
      const { body } = await getAs(MEMBER);
      const serialized = JSON.stringify(body);
      expect(serialized).not.toMatch(/readingState|readingActivity|readBy|quotedText|SECRET-QUOTE|SECRET-BODY/);
      for (const item of body!.items) {
        expect(Object.keys(item).sort()).toEqual([
          "artifactType", "author", "createdAt", "deepLink", "id", "paperId", "paperTitle", "replyCount", "topicIds", "visibility"
        ]);
      }
    });

    it("keeps cross-workspace artifacts out of the view and rejects cross-workspace access", async () => {
      const { body } = await getAs(MEMBER);
      expect(keys(body)).not.toContain(`annotation:${A_PX}`);
      expect(keys(body)).not.toContain(`comment:${C_PX}`);
      expect((await getAs(MEMBER, "", WS_OTHER)).response.status).toBe(404);
    });

    it("lists contributions on archived papers under current visibility semantics", async () => {
      const { body } = await getAs(MEMBER, "?paperId=" + P_ARCHIVED);
      expect(keys(body)).toContain(`annotation:${A_ARCHIVED_PAPER}`);
    });
  });

  describe("filters and reply aggregation", () => {
    it("filters by paper, member, type and combinations", async () => {
      expect(keys((await getAs(MEMBER, `?paperId=${P2}`)).body)).toEqual(
        expect.arrayContaining([`annotation:${A_P2}`, `comment:${C_ROOT_P2}`])
      );
      const byMember = keys((await getAs(MEMBER, `?memberId=${MEMBER}`)).body);
      expect(byMember).toContain(`annotation:${A_WS}`);
      expect(byMember).not.toContain(`annotation:${A_PERSONAL_OWNER}`);
      const byType = keys((await getAs(MEMBER, "?type=annotation")).body);
      expect(byType.every((key) => key.startsWith("annotation:"))).toBe(true);
      const combined = keys((await getAs(MEMBER, `?paperId=${P1}&type=comment&memberId=${MEMBER}`)).body);
      expect(combined).toEqual([`comment:${C_ROOT_P1}`]);
    });

    it("resolves the active topic subtree and excludes archived topics", async () => {
      const subtree = keys((await getAs(MEMBER, `?topicId=${T_ROOT}`)).body);
      expect(subtree).toContain(`annotation:${A_WS}`);
      expect(subtree).toContain(`annotation:${A_PERSONAL_MEMBER}`);
      expect(subtree).not.toContain(`annotation:${A_P2}`);
      const child = keys((await getAs(MEMBER, `?topicId=${T_CHILD}`)).body);
      expect(child).toContain(`annotation:${A_WS}`); // child topic is linked to P1
      expect((await getAs(MEMBER, `?topicId=${T_ARCHIVED}`)).response.status).toBe(200);
      expect(keys((await getAs(MEMBER, `?topicId=${T_ARCHIVED}`)).body)).toEqual([]);
      expect((await getAs(MEMBER, "?topicId=missing-topic")).response.status).toBe(404);
    });

    it("returns active topic ids and stable deep links with current-user attribution", async () => {
      const { body } = await getAs(MEMBER, `?paperId=${P1}&type=annotation&memberId=${MEMBER}`);
      const annotation = body!.items.find((item) => item.id === A_WS)!;
      expect(annotation.topicIds).toEqual(expect.arrayContaining([T_ROOT, T_CHILD]));
      expect(annotation.topicIds).not.toContain(T_ARCHIVED);
      expect(annotation.paperId).toBe(P1);
      expect(annotation.paperTitle).toBe("Primary Paper");
      expect(annotation.author).toEqual({ id: MEMBER, name: "Team Member" });
      expect(annotation).not.toHaveProperty("author.snapshot");
      expect(annotation.deepLink).toBe(
        `/papers/${P1}?workspaceId=${WS}&artifact=annotation&artifactId=${A_WS}`
      );
      expect(new Date(annotation.createdAt as string).getUTCFullYear()).toBe(2024);
    });

    it("counts only visible replies and never emits reply rows", async () => {
      const { body } = await getAs(MEMBER, `?paperId=${P1}&type=annotation&memberId=${MEMBER}`);
      const annotation = body!.items.find((item) => item.id === A_WS)!;
      expect(annotation.replyCount).toBe(2);
      const personal = body!.items.find((item) => item.id === A_PERSONAL_MEMBER)!;
      expect(personal.replyCount).toBe(2);
      const asOwner = (await getAs(OWNER, `?paperId=${P1}&type=annotation`)).body!;
      expect(asOwner.items.find((item) => item.id === A_WS)!.replyCount).toBe(2);
      expect(asOwner.items.some((item) => item.id === A_PERSONAL_MEMBER)).toBe(false);
      expect(body!.items.every((item) => String(item.artifactType) !== "reply")).toBe(true);
    });
  });

  describe("pagination", () => {
    it("pages with a stable cursor, no duplicates and no skipped rows", async () => {
      const first = (await getAs(MEMBER, "?limit=2")).body!;
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).not.toBeNull();
      const second = (await getAs(MEMBER, `?limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`)).body!;
      const all = [...keys(first), ...keys(second)];
      expect(new Set(all).size).toBe(all.length);
      expect(second.items.length).toBeGreaterThan(0);

      const extraId = id("annotation-later");
      await db.annotation.create({
        data: {
          id: extraId,
          workspaceId: WS,
          paperId: P1,
          authorId: MEMBER,
          visibility: "WORKSPACE",
          type: "highlight",
          pageNumber: 1,
          position,
          createdAt: new Date("2023-06-01T00:00:00.000Z")
        }
      });
      const firstAgain = (await getAs(MEMBER, "?limit=2")).body!;
      expect(keys(firstAgain)).toEqual(keys(first)); // insertion after the cursor page does not reorder it
      const pageThrough = async () => {
        const observed: string[] = [];
        let cursor: string | null = null;
        do {
          const page: ContributionBody = (await getAs(MEMBER, `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)).body!;
          observed.push(...keys(page));
          cursor = page.nextCursor;
        } while (cursor !== null);
        return observed;
      };
      const walked = await pageThrough();
      expect(new Set(walked).size).toBe(walked.length);
      expect(walked).toContain(`annotation:${extraId}`);
      // Regression: the cursor predicate must never replace visibility on
      // subsequent pages.
      expect(walked).not.toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(walked).not.toContain(`comment:${C_OWNER_PRIVATE_ROOT}`);
      await db.annotation.delete({ where: { id: extraId } });
    });

    it("rejects invalid cursors and invalid limits, and caps limit at 100", async () => {
      expect((await getAs(MEMBER, "?cursor=not-a-cursor")).response.status).toBe(400);
      expect((await getAs(MEMBER, "?limit=0")).response.status).toBe(400);
      const capped = (await getAs(MEMBER, "?limit=200")).body!;
      expect(capped.limit).toBe(100);
      expect(capped.items.length).toBeLessThanOrEqual(100);
    });
  });

  /**
   * P3-T06 combined-filter regression (Decision C). P1 is linked into the
   * active T_ROOT subtree; P2 is linked only into T_P2. Before the fix,
   * `paperId ?? topicPaperIds` ignored the topic subtree whenever a paper was
   * supplied, so `topicId=T_ROOT&paperId=P2` wrongly returned P2 rows.
   */
  describe("combined paperId + topicId filter (defect regression)", () => {
    it("3. returns matching annotations and comments when the paper is inside the topic subtree", async () => {
      const { body } = await getAs(MEMBER, `?topicId=${T_ROOT}&paperId=${P1}`);
      expect(keys(body)).toContain(`annotation:${A_WS}`);
      expect(keys(body)).toContain(`comment:${C_ROOT_P1}`);
      expect(keys(body)).not.toContain(`annotation:${A_P2}`);
      expect(keys(body)).not.toContain(`comment:${C_ROOT_P2}`);
    });

    it("4. returns an empty page when the paper is outside the topic subtree", async () => {
      const { response, body } = await getAs(MEMBER, `?topicId=${T_ROOT}&paperId=${P2}`);
      expect(response.status).toBe(200);
      expect(body!.items).toEqual([]);
      expect(body!.nextCursor).toBeNull();
    });

    it("6. applies SQL-level visibility with both filters active (personal only for its author)", async () => {
      const asMember = keys((await getAs(MEMBER, `?topicId=${T_ROOT}&paperId=${P1}`)).body);
      expect(asMember).toContain(`annotation:${A_PERSONAL_MEMBER}`);
      expect(asMember).not.toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(asMember).not.toContain(`comment:${C_OWNER_PRIVATE_ROOT}`);

      const asOwner = keys((await getAs(OWNER, `?topicId=${T_ROOT}&paperId=${P1}`)).body);
      expect(asOwner).toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(asOwner).not.toContain(`annotation:${A_PERSONAL_MEMBER}`);
    });

    it("7. pages stably with combined filters: no duplicates, all pages filtered, no personal leak", async () => {
      const observed: string[] = [];
      let cursor: string | null = null;
      do {
        const suffix: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
        const page: ContributionBody = (await getAs(MEMBER, `?topicId=${T_ROOT}&paperId=${P1}&limit=1${suffix}`)).body!;
        expect(page.items).toHaveLength(1);
        expect(page.items.every((item: Record<string, unknown>) => item.paperId === P1)).toBe(true);
        observed.push(...keys(page));
        cursor = page.nextCursor;
      } while (cursor !== null);

      expect(new Set(observed).size).toBe(observed.length);
      expect(observed).toContain(`annotation:${A_WS}`);
      expect(observed).toContain(`comment:${C_ROOT_P1}`);
      expect(observed).not.toContain(`annotation:${A_P2}`);
      expect(observed).not.toContain(`annotation:${A_PERSONAL_OWNER}`);
      expect(observed).not.toContain(`comment:${C_OWNER_PRIVATE_ROOT}`);
    });
  });

  describe("larger-dataset sanity", () => {
    it("pages 200+ artifacts with bounded queries and no duplicates", async () => {
      const perfPaper = id("paper-perf");
      await db.paper.create({
        data: { id: perfPaper, title: "Performance Paper", authors: [], source: `p3t06-${run}`, sourceId: perfPaper }
      });
      await db.workspacePaper.create({
        data: { workspaceId: WS, paperId: perfPaper, state: "visible" }
      });
      await db.libraryResource.create({
        data: {
          workspaceId: WS,
          paperId: perfPaper,
          category: "PAPER",
          title: "Performance Paper",
          ownerNameSnapshot: "P3-T06 fixture",
          accessScope: "WORKSPACE",
          state: "ACTIVE"
        }
      });
      const annotations = Array.from({ length: 120 }, (_, index) => ({
        id: id(`perf-annotation-${index}`),
        workspaceId: WS,
        paperId: perfPaper,
        authorId: MEMBER,
        visibility: "WORKSPACE" as const,
        type: "highlight" as const,
        pageNumber: 1,
        position,
        createdAt: new Date(Date.UTC(2022, 0, 1, 0, 0, index))
      }));
      const comments = Array.from({ length: 120 }, (_, index) => ({
        id: id(`perf-comment-${index}`),
        workspaceId: WS,
        paperId: perfPaper,
        authorId: MEMBER,
        body: "bulk comment",
        createdAt: new Date(Date.UTC(2022, 1, 1, 0, 0, index))
      }));
      await db.annotation.createMany({ data: annotations });
      await db.comment.createMany({ data: comments });

      const started = Date.now();
      const observed: string[] = [];
      let cursor: string | null = null;
      do {
        const page: ContributionBody = (
          await getAs(MEMBER, `?limit=100&paperId=${perfPaper}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)
        ).body!;
        expect(page.items.length).toBeLessThanOrEqual(100);
        observed.push(...keys(page));
        cursor = page.nextCursor;
      } while (cursor !== null);
      const elapsed = Date.now() - started;

      expect(observed).toHaveLength(240);
      expect(new Set(observed).size).toBe(240);
      expect(elapsed).toBeLessThan(10_000); // generous CI guard against pathological queries

      await db.comment.deleteMany({ where: { paperId: perfPaper } });
      await db.annotation.deleteMany({ where: { paperId: perfPaper } });
      await db.workspacePaper.delete({ where: { workspaceId_paperId: { workspaceId: WS, paperId: perfPaper } } });
      await db.paper.delete({ where: { id: perfPaper } });
    });
  });
});
