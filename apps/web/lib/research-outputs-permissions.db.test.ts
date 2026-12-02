import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  createDiscussion,
  deleteDiscussion,
  updateDiscussion
} from "./discussions";
import {
  archiveReadingReport,
  archiveResearchFinding,
  createReadingReport,
  createResearchFinding,
  getReadingReport,
  listResearchFindings,
  publishReadingReport,
  publishResearchFinding,
  shareReadingReport,
  shareResearchFinding,
  updateReadingReport,
  updateResearchFinding
} from "./research-outputs";

/**
 * P5-T04 — real-PostgreSQL permission and audit rehearsal for the Phase 5
 * research-output domain.
 *
 * Skipped unless `P5_T04_TEST_DATABASE_URL` (or an older P5/P4 gate) points at a
 * disposable database.
 */
const databaseUrl =
  process.env.P5_T04_TEST_DATABASE_URL ??
  process.env.P5_T03_TEST_DATABASE_URL ??
  process.env.P5_T01_TEST_DATABASE_URL ??
  process.env.P4_T08_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p5_t04|p5_t03|p5_t01|p4_t08/i.test(databaseName)) {
    throw new Error(`Refusing to run destructive permission tests against "${databaseName}".`);
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The P5-T04 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `p5t04-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const USER4 = `${run}-user-4`;

const OWNER = { id: USER1, name: "Alice", role: "owner" as const };
const MEMBER = { id: USER2, name: "Bob", role: "member" as const };
const OUTSIDER = { id: USER3, name: "Carol", role: "owner" as const };
const LATER = { id: USER4, name: "Dave", role: "member" as const };

let prisma: PrismaClient;

/**
 * Wrap the real client so Activity creation fails inside an interactive
 * transaction. This proves the business mutation rolls back rather than
 * leaving a row without its contribution event.
 */
function failingActivityClient(client: PrismaClient): PrismaClient {
  const transaction = client.$transaction.bind(client);
  return new Proxy(client, {
    get(target, property) {
      if (property === "$transaction") {
        return (fn: (tx: unknown) => Promise<unknown>, options?: unknown) =>
          transaction(async (tx) => {
            const txProxy = new Proxy(tx as object, {
              get(txTarget, txProperty) {
                if (txProperty === "activity") {
                  return {
                    create: async () => {
                      throw new Error("activity unavailable");
                    }
                  };
                }
                const value = Reflect.get(txTarget, txProperty);
                return typeof value === "function" ? value.bind(txTarget) : value;
              }
            });
            return fn(txProxy);
          }, options as never);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) as PrismaClient;
}

/** Same seam for the append-only audit writer. */
function failingAuditClient(client: PrismaClient): PrismaClient {
  const transaction = client.$transaction.bind(client);
  return new Proxy(client, {
    get(target, property) {
      if (property === "$transaction") {
        return (fn: (tx: unknown) => Promise<unknown>, options?: unknown) =>
          transaction(async (tx) => {
            const txProxy = new Proxy(tx as object, {
              get(txTarget, txProperty) {
                if (txProperty === "auditEvent") {
                  return {
                    create: async () => {
                      throw new Error("audit unavailable");
                    }
                  };
                }
                const value = Reflect.get(txTarget, txProperty);
                return typeof value === "function" ? value.bind(txTarget) : value;
              }
            });
            return fn(txProxy);
          }, options as never);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) as PrismaClient;
}

describeDb("P5-T04 research-output permissions and audit", () => {
  let sharedReportId: string;
  let personalReportId: string;
  let sharedFindingId: string;
  let memberPersonalFindingId: string;
  let personalLinkedFindingId: string;
  let otherWorkspaceReportId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" },
        { id: USER4, email: `${USER4}@example.test`, name: "Dave", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "P5-T04 workspace one" },
        { id: WS2, name: "P5-T04 workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS1, userId: USER2, role: "member" },
        { workspaceId: WS1, userId: USER4, role: "member" },
        { workspaceId: WS2, userId: USER3, role: "owner" }
      ]
    });

    const shared = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Shared report" },
      prisma
    );
    sharedReportId = shared.id;
    const personal = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Personal report", visibility: "PERSONAL" },
      prisma
    );
    personalReportId = personal.id;

    const sharedFinding = await createResearchFinding(
      {
        workspaceId: WS1,
        actor: OWNER,
        statement: "Shared finding",
        reportId: sharedReportId
      },
      prisma
    );
    sharedFindingId = sharedFinding.id;

    const memberPersonal = await createResearchFinding(
      {
        workspaceId: WS1,
        actor: MEMBER,
        statement: "Bob's private finding",
        reportId: sharedReportId,
        visibility: "PERSONAL"
      },
      prisma
    );
    memberPersonalFindingId = memberPersonal.id;

    // A WORKSPACE-visible finding may be anchored to the author's own PERSONAL
    // report. Other members may read the finding, but never the report title.
    const personalLinked = await createResearchFinding(
      {
        workspaceId: WS1,
        actor: OWNER,
        statement: "Visible finding with private report",
        reportId: personalReportId
      },
      prisma
    );
    personalLinkedFindingId = personalLinked.id;

    const other = await createReadingReport(
      { workspaceId: WS2, actor: OUTSIDER, title: "Other workspace report" },
      prisma
    );
    otherWorkspaceReportId = other.id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.user.deleteMany({
      where: { id: { in: [USER1, USER2, USER3, USER4] } }
    });
    await prisma.$disconnect();
  });

  it("filters related PERSONAL records and finding counts per viewer", async () => {
    const ownerReport = await getReadingReport(
      { workspaceId: WS1, viewerId: USER1, reportId: sharedReportId },
      prisma
    );
    expect(ownerReport.findingCount).toBe(1);

    const memberReport = await getReadingReport(
      { workspaceId: WS1, viewerId: USER2, reportId: sharedReportId },
      prisma
    );
    expect(memberReport.findingCount).toBe(2);

    const memberFindings = await listResearchFindings(
      {
        workspaceId: WS1,
        viewerId: USER2,
        filters: { includeArchived: false, limit: 50 }
      },
      prisma
    );
    const memberLinked = memberFindings.items.find(
      (row) => row.id === personalLinkedFindingId
    );
    expect(memberLinked?.report).toBeNull();
    expect(JSON.stringify(memberFindings)).not.toContain("Personal report");

    const ownerFindings = await listResearchFindings(
      {
        workspaceId: WS1,
        viewerId: USER1,
        filters: { includeArchived: false, limit: 50 }
      },
      prisma
    );
    expect(
      ownerFindings.items.find((row) => row.id === personalLinkedFindingId)?.report
    ).toEqual({ id: personalReportId, title: "Personal report" });

    // Filtering by an inaccessible PERSONAL report is an empty result, not an
    // existence oracle for the visible finding linked to it.
    const memberFiltered = await listResearchFindings(
      {
        workspaceId: WS1,
        viewerId: USER2,
        filters: { includeArchived: false, reportId: personalReportId, limit: 50 }
      },
      prisma
    );
    expect(memberFiltered.items).toEqual([]);
  });

  it("returns 404, not 403, when another member mutates hidden PERSONAL content", async () => {
    for (const action of [
      () =>
        updateReadingReport(
          {
            workspaceId: WS1,
            reportId: personalReportId,
            actor: MEMBER,
            title: "Probe"
          },
          prisma
        ),
      () =>
        archiveReadingReport(
          { workspaceId: WS1, reportId: personalReportId, actor: MEMBER },
          prisma
        ),
      () =>
        publishReadingReport(
          { workspaceId: WS1, reportId: personalReportId, actor: MEMBER },
          prisma
        )
    ]) {
      await expect(action()).rejects.toMatchObject({
        status: 404,
        code: "REPORT_NOT_FOUND"
      });
    }

    // The author may still edit and publish the same row.
    const personal = await publishReadingReport(
      { workspaceId: WS1, reportId: personalReportId, actor: OWNER },
      prisma
    );
    expect(personal.status).toBe("PUBLISHED");
    expect(personal.visibility).toBe("PERSONAL");

    // The same rule applies to another author's PERSONAL finding.
    for (const action of [
      () =>
        updateResearchFinding(
          {
            workspaceId: WS1,
            findingId: memberPersonalFindingId,
            actor: OWNER,
            statement: "Probe"
          },
          prisma
        ),
      () =>
        archiveResearchFinding(
          { workspaceId: WS1, findingId: memberPersonalFindingId, actor: OWNER },
          prisma
        ),
      () =>
        publishResearchFinding(
          { workspaceId: WS1, findingId: memberPersonalFindingId, actor: OWNER },
          prisma
        )
    ]) {
      await expect(action()).rejects.toMatchObject({
        status: 404,
        code: "FINDING_NOT_FOUND"
      });
    }
  });

  it("enforces Discussion anchor visibility for update and delete", async () => {
    const privateThread = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "FINDING",
        anchorId: memberPersonalFindingId,
        body: "Private thread"
      },
      prisma
    );
    await expect(
      updateDiscussion(
        {
          workspaceId: WS1,
          discussionId: privateThread.id,
          actor: OWNER,
          body: "Owner probe"
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });
    await expect(
      deleteDiscussion(
        { workspaceId: WS1, discussionId: privateThread.id, actor: OWNER },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "DISCUSSION_ANCHOR_NOT_FOUND" });

    const ownEdit = await updateDiscussion(
      {
        workspaceId: WS1,
        discussionId: privateThread.id,
        actor: MEMBER,
        body: "Member edit"
      },
      prisma
    );
    expect(ownEdit.body).toBe("Member edit");

    const sharedThread = await createDiscussion(
      {
        workspaceId: WS1,
        actor: MEMBER,
        anchorType: "FINDING",
        anchorId: sharedFindingId,
        body: "Shared thread"
      },
      prisma
    );
    // WORKSPACE moderation remains available to OWNER/ADMIN.
    const moderated = await updateDiscussion(
      {
        workspaceId: WS1,
        discussionId: sharedThread.id,
        actor: OWNER,
        body: "Moderated"
      },
      prisma
    );
    expect(moderated.body).toBe("Moderated");
  });

  it("forbids non-author WORKSPACE mutations with 403", async () => {    await expect(
      updateReadingReport(
        { workspaceId: WS1, reportId: sharedReportId, actor: MEMBER, title: "Probe" },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(
      archiveReadingReport(
        { workspaceId: WS1, reportId: sharedReportId, actor: MEMBER },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(
      publishReadingReport(
        { workspaceId: WS1, reportId: sharedReportId, actor: MEMBER },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("authorizes report anchors with the central visibility predicate", async () => {
    await expect(
      createResearchFinding(
        {
          workspaceId: WS1,
          actor: MEMBER,
          statement: "Cross tenant anchor",
          reportId: otherWorkspaceReportId
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_NOT_FOUND" });

    await expect(
      createResearchFinding(
        {
          workspaceId: WS1,
          actor: MEMBER,
          statement: "Private anchor probe",
          reportId: personalReportId
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_NOT_FOUND" });

    await expect(
      updateResearchFinding(
        {
          workspaceId: WS1,
          findingId: sharedFindingId,
          actor: MEMBER,
          reportId: personalReportId
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    // The author may move their own finding back onto their own private report.
    const moved = await updateResearchFinding(
      {
        workspaceId: WS1,
        findingId: sharedFindingId,
        actor: OWNER,
        reportId: personalReportId
      },
      prisma
    );
    expect(moved.report).toEqual({ id: personalReportId, title: "Personal report" });
  });

  it("emits WORKSPACE contribution Activity only, with id-only metadata", async () => {
    const report = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Activity report" },
      prisma
    );
    const created = await prisma.activity.findMany({
      where: { workspaceId: WS1, type: "READING_REPORT_CREATED", resourceId: report.id }
    });
    expect(created).toHaveLength(1);
    expect(created[0]?.metadata).toEqual({ reportId: report.id });
    expect(JSON.stringify(created[0]?.metadata)).not.toContain("Activity report");

    const privateReport = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Private activity", visibility: "PERSONAL" },
      prisma
    );
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "READING_REPORT_CREATED", resourceId: privateReport.id }
      })
    ).toBe(0);

    await updateReadingReport(
      { workspaceId: WS1, reportId: report.id, actor: OWNER, body: "Updated body" },
      prisma
    );
    await updateReadingReport(
      { workspaceId: WS1, reportId: privateReport.id, actor: OWNER, body: "Private body" },
      prisma
    );
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "READING_REPORT_UPDATED", resourceId: report.id }
      })
    ).toBe(1);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "READING_REPORT_UPDATED", resourceId: privateReport.id }
      })
    ).toBe(0);

    await archiveReadingReport(
      { workspaceId: WS1, reportId: report.id, actor: OWNER },
      prisma
    );
    await archiveReadingReport(
      { workspaceId: WS1, reportId: report.id, actor: OWNER },
      prisma
    );
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "READING_REPORT_ARCHIVED", resourceId: report.id }
      })
    ).toBe(1);

    const finding = await createResearchFinding(
      { workspaceId: WS1, actor: OWNER, statement: "Activity finding" },
      prisma
    );
    await updateResearchFinding(
      { workspaceId: WS1, findingId: finding.id, actor: OWNER, detail: "Updated detail" },
      prisma
    );
    await archiveResearchFinding(
      { workspaceId: WS1, findingId: finding.id, actor: OWNER },
      prisma
    );
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "RESEARCH_FINDING_CREATED", resourceId: finding.id }
      })
    ).toBe(1);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "RESEARCH_FINDING_UPDATED", resourceId: finding.id }
      })
    ).toBe(1);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "RESEARCH_FINDING_ARCHIVED", resourceId: finding.id }
      })
    ).toBe(1);

    // CRUD is contribution activity, not security audit.
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, targetId: { in: [report.id, finding.id] } }
      })
    ).toBe(0);
  });

  it("rejects sharing an archived PERSONAL output without an event", async () => {
    const report = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Archived private", visibility: "PERSONAL" },
      prisma
    );
    await archiveReadingReport(
      { workspaceId: WS1, reportId: report.id, actor: OWNER },
      prisma
    );
    await expect(
      shareReadingReport(
        {
          workspaceId: WS1,
          workspaceName: "P5-T04 workspace one",
          reportId: report.id,
          actor: OWNER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "OUTPUT_ARCHIVED" });
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_SHARED", targetId: report.id }
      })
    ).toBe(0);
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "CONTENT_SHARED", resourceId: report.id }
      })
    ).toBe(0);

    const finding = await createResearchFinding(
      { workspaceId: WS1, actor: OWNER, statement: "Archived private finding", visibility: "PERSONAL" },
      prisma
    );
    await archiveResearchFinding(
      { workspaceId: WS1, findingId: finding.id, actor: OWNER },
      prisma
    );
    await expect(
      shareResearchFinding(
        {
          workspaceId: WS1,
          workspaceName: "P5-T04 workspace one",
          findingId: finding.id,
          actor: OWNER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 409, code: "OUTPUT_ARCHIVED" });
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_SHARED", targetId: finding.id }
      })
    ).toBe(0);
  });

  it("rolls the business mutation back when Activity creation fails", async () => {
    const failing = failingActivityClient(prisma);

    await expect(
      createReadingReport(
        { workspaceId: WS1, actor: OWNER, title: "Rollback report" },
        failing
      )
    ).rejects.toThrow("activity unavailable");
    expect(
      await prisma.readingReport.count({
        where: { workspaceId: WS1, title: "Rollback report" }
      })
    ).toBe(0);

    const report = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Stable report", body: "Original" },
      prisma
    );
    await expect(
      updateReadingReport(
        { workspaceId: WS1, reportId: report.id, actor: OWNER, body: "Changed" },
        failing
      )
    ).rejects.toThrow("activity unavailable");
    const unchanged = await prisma.readingReport.findUniqueOrThrow({
      where: { id: report.id }
    });
    expect(unchanged.body).toBe("Original");
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "READING_REPORT_UPDATED", resourceId: report.id }
      })
    ).toBe(0);

    await expect(
      archiveReadingReport(
        { workspaceId: WS1, reportId: report.id, actor: OWNER },
        failing
      )
    ).rejects.toThrow("activity unavailable");
    expect(
      (await prisma.readingReport.findUniqueOrThrow({ where: { id: report.id } })).archivedAt
    ).toBeNull();
  });

  it("rolls publication back when the audit write fails", async () => {
    const report = await createReadingReport(
      { workspaceId: WS1, actor: OWNER, title: "Audit rollback report" },
      prisma
    );
    const failing = failingAuditClient(prisma);
    await expect(
      publishReadingReport(
        { workspaceId: WS1, reportId: report.id, actor: OWNER },
        failing
      )
    ).rejects.toThrow("audit unavailable");

    const row = await prisma.readingReport.findUniqueOrThrow({ where: { id: report.id } });
    expect(row.status).toBe("DRAFT");
    expect(row.publishedAt).toBeNull();
    expect(
      await prisma.activity.count({
        where: { workspaceId: WS1, type: "CONTENT_PUBLISHED", resourceId: report.id }
      })
    ).toBe(0);
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: WS1, action: "CONTENT_PUBLISHED", targetId: report.id }
      })
    ).toBe(0);
  });

  it("retains audit actor snapshots after the actor is deleted", async () => {
    const report = await createReadingReport(
      { workspaceId: WS1, actor: LATER, title: "Later report" },
      prisma
    );
    await publishReadingReport(
      { workspaceId: WS1, reportId: report.id, actor: LATER },
      prisma
    );
    await prisma.user.delete({ where: { id: USER4 } });

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        workspaceId: WS1,
        action: "CONTENT_PUBLISHED",
        targetId: report.id
      }
    });
    expect(audit.actorId).toBe(USER4);
    expect(audit.actorName).toBe("Dave");
    expect(audit.workspaceId).toBe(WS1);
    expect(audit.metadata).toEqual({ reportId: report.id });

    const retained = await prisma.readingReport.findUniqueOrThrow({
      where: { id: report.id }
    });
    expect(retained.authorId).toBeNull();
    expect(retained.authorNameSnapshot).toBe("Dave");
  });
});
