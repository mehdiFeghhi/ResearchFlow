import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  archiveReadingReport,
  createReadingReport,
  createResearchFinding,
  getReadingReport,
  listReadingReports,
  listResearchFindings,
  publishReadingReport,
  shareReadingReport,
  updateReadingReport
} from "./research-outputs";

/**
 * P5-T01 — real-PostgreSQL rehearsal for reading reports, findings, visibility,
 * tenant anchoring and the FindingRelation schema.
 *
 * Skipped unless `P5_T01_TEST_DATABASE_URL` (or the P4-T08/P4-T02 variable)
 * points at a disposable database.
 */
const databaseUrl =
  process.env.P5_T01_TEST_DATABASE_URL ??
  process.env.P4_T08_TEST_DATABASE_URL ??
  process.env.P4_T02_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p5_t01|p4_t08/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive research-output tests against "${databaseName}".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The P5 test database URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `p5t01-${Date.now()}`;
const WS1 = `${run}-ws-1`;
const WS2 = `${run}-ws-2`;
const USER1 = `${run}-user-1`;
const USER2 = `${run}-user-2`;
const USER3 = `${run}-user-3`;
const PAPER1 = `${run}-paper-1`;
const PAPER2 = `${run}-paper-2`;

const OWNER = { id: USER1, name: "Alice", role: "owner" as const };
const MEMBER = { id: USER2, name: "Bob", role: "member" as const };
const OUTSIDER = { id: USER3, name: "Carol", role: "owner" as const };

let prisma: PrismaClient;

describeDb("P5-T01 reading reports, findings and isolation", () => {
  let reportId: string;
  let personalReportId: string;
  let findingId: string;
  let otherFindingId: string;

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.createMany({
      data: [
        { id: USER1, email: `${USER1}@example.test`, name: "Alice", passwordHash: "test" },
        { id: USER2, email: `${USER2}@example.test`, name: "Bob", passwordHash: "test" },
        { id: USER3, email: `${USER3}@example.test`, name: "Carol", passwordHash: "test" }
      ]
    });
    await prisma.workspace.createMany({
      data: [
        { id: WS1, name: "P5 workspace one" },
        { id: WS2, name: "P5 workspace two" }
      ]
    });
    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: WS1, userId: USER1, role: "owner" },
        { workspaceId: WS1, userId: USER2, role: "member" },
        { workspaceId: WS2, userId: USER3, role: "owner" }
      ]
    });
    await prisma.paper.createMany({
      data: [
        { id: PAPER1, title: "P5 paper one", authors: [], source: "manual" },
        { id: PAPER2, title: "P5 paper two", authors: [], source: "manual" }
      ]
    });
    await prisma.workspacePaper.createMany({
      data: [
        { workspaceId: WS1, paperId: PAPER1 },
        { workspaceId: WS2, paperId: PAPER2 }
      ]
    });
    await prisma.libraryResource.createMany({
      data: [
        { workspaceId: WS1, paperId: PAPER1, category: "PAPER", title: "Report paper one", ownerId: OWNER.id, ownerNameSnapshot: "Owner", accessScope: "WORKSPACE" },
        { workspaceId: WS2, paperId: PAPER2, category: "PAPER", title: "Report paper two", ownerId: OWNER.id, ownerNameSnapshot: "Owner", accessScope: "WORKSPACE" }
      ]
    });

    const report = await createReadingReport(
      {
        workspaceId: WS1,
        actor: OWNER,
        title: "Shared reading report",
        body: "**Findings** from the paper.",
        paperId: PAPER1
      },
      prisma
    );
    reportId = report.id;

    const personal = await createReadingReport(
      {
        workspaceId: WS1,
        actor: OWNER,
        title: "Private draft",
        body: "Only Alice can see this.",
        visibility: "PERSONAL"
      },
      prisma
    );
    personalReportId = personal.id;

    const finding = await createResearchFinding(
      {
        workspaceId: WS1,
        actor: OWNER,
        statement: "The method improves throughput.",
        detail: "Measured on two workloads.",
        paperId: PAPER1,
        reportId: report.id
      },
      prisma
    );
    findingId = finding.id;

    const second = await createResearchFinding(
      {
        workspaceId: WS1,
        actor: MEMBER,
        statement: "A second finding.",
        paperId: PAPER1
      },
      prisma
    );
    otherFindingId = second.id;

    await createReadingReport(
      { workspaceId: WS2, actor: OUTSIDER, title: "Other workspace report" },
      prisma
    );
    await createResearchFinding(
      { workspaceId: WS2, actor: OUTSIDER, statement: "Other workspace finding" },
      prisma
    );
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS1, WS2] } } });
    await prisma.paper.deleteMany({ where: { id: { in: [PAPER1, PAPER2] } } });
    await prisma.user.deleteMany({ where: { id: { in: [USER1, USER2, USER3] } } });
    await prisma.$disconnect();
  });

  it("creates and lists reports scoped to the Workspace and visibility", async () => {
    const ownerPage = await listReadingReports(
      {
        workspaceId: WS1,
        viewerId: USER1,
        filters: { includeArchived: false, limit: 20 }
      },
      prisma
    );
    expect(ownerPage.items).toHaveLength(2);
    expect(ownerPage.items.map((row) => row.id)).toEqual(
      expect.arrayContaining([reportId, personalReportId])
    );
    expect(ownerPage.items.find((row) => row.id === reportId)?.paper).toEqual({
      id: PAPER1,
      title: "P5 paper one"
    });

    const memberPage = await listReadingReports(
      {
        workspaceId: WS1,
        viewerId: USER2,
        filters: { includeArchived: false, limit: 20 }
      },
      prisma
    );
    expect(memberPage.items.map((row) => row.id)).toEqual([reportId]);

    await expect(
      getReadingReport(
        { workspaceId: WS1, viewerId: USER2, reportId: personalReportId },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_NOT_FOUND" });
  });

  it("filters findings by report and never leaks across Workspaces", async () => {
    const page = await listResearchFindings(
      {
        workspaceId: WS1,
        viewerId: USER2,
        filters: { includeArchived: false, reportId, limit: 20 }
      },
      prisma
    );
    expect(page.items.map((row) => row.id)).toEqual([findingId]);
    expect(page.items[0]?.report).toEqual({ id: reportId, title: "Shared reading report" });

    const ws2 = await listResearchFindings(
      {
        workspaceId: WS2,
        viewerId: USER3,
        filters: { includeArchived: false, limit: 20 }
      },
      prisma
    );
    expect(ws2.items.map((row) => row.statement)).toEqual(["Other workspace finding"]);
    expect(ws2.items.map((row) => row.id)).not.toContain(findingId);
  });

  it("rejects a paper or report anchor from another Workspace", async () => {
    await expect(
      createReadingReport(
        {
          workspaceId: WS1,
          actor: OWNER,
          title: "Cross tenant paper",
          paperId: PAPER2
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_PAPER_NOT_FOUND" });

    const otherReport = await prisma.readingReport.findFirstOrThrow({
      where: { workspaceId: WS2 }
    });
    await expect(
      createResearchFinding(
        {
          workspaceId: WS1,
          actor: OWNER,
          statement: "Cross tenant report",
          reportId: otherReport.id
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_NOT_FOUND" });
  });

  it("updates, publishes and archives while preserving attribution", async () => {
    const updated = await updateReadingReport(
      {
        workspaceId: WS1,
        reportId,
        actor: OWNER,
        title: "Updated reading report",
        body: "Revised body"
      },
      prisma
    );
    expect(updated.title).toBe("Updated reading report");
    expect(updated.author).toEqual({ id: USER1, name: "Alice", formerMember: false });

    const published = await publishReadingReport(
      { workspaceId: WS1, reportId, actor: OWNER },
      prisma
    );
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();

    // A repeat publication is an idempotent success.
    const repeated = await publishReadingReport(
      { workspaceId: WS1, reportId, actor: OWNER },
      prisma
    );
    expect(repeated.publishedAt).toBe(published.publishedAt);

    const archived = await archiveReadingReport(
      { workspaceId: WS1, reportId, actor: OWNER },
      prisma
    );
    expect(archived.archivedAt).not.toBeNull();
    const active = await listReadingReports(
      {
        workspaceId: WS1,
        viewerId: USER1,
        filters: { includeArchived: false, limit: 20 }
      },
      prisma
    );
    expect(active.items.map((row) => row.id)).not.toContain(reportId);
  });

  it("shares PERSONAL output only by the author and emits sanitized event rows", async () => {
    const shared = await shareReadingReport(
      {
        workspaceId: WS1,
        workspaceName: "P5 workspace one",
        reportId: personalReportId,
        actor: OWNER
      },
      prisma
    );
    expect(shared.shared).toBe(true);
    expect(shared.report.visibility).toBe("WORKSPACE");

    await expect(
      shareReadingReport(
        {
          workspaceId: WS1,
          workspaceName: "P5 workspace one",
          reportId: personalReportId,
          actor: MEMBER
        },
        prisma
      )
    ).rejects.toMatchObject({ status: 404, code: "REPORT_NOT_FOUND" });

    const audit = await prisma.auditEvent.findFirst({
      where: {
        workspaceId: WS1,
        action: "CONTENT_SHARED",
        targetType: "reading_report",
        targetId: personalReportId
      }
    });
    expect(audit?.actorName).toBe("Alice");
    expect(audit?.metadata).toEqual({ reportId: personalReportId });
    const activity = await prisma.activity.findFirst({
      where: {
        workspaceId: WS1,
        type: "CONTENT_SHARED",
        resourceType: "reading_report",
        resourceId: personalReportId
      }
    });
    expect(activity?.actorNameSnapshot).toBe("Alice");
    expect(activity?.metadata).toEqual({ reportId: personalReportId });
  });

  it("retains reports and findings with a former-member snapshot after author deletion", async () => {
    const before = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    expect(before.authorId).toBe(USER1);

    await prisma.user.delete({ where: { id: USER1 } });

    const report = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    expect(report.authorId).toBeNull();
    expect(report.authorNameSnapshot).toBe("Alice");
    const findings = await prisma.researchFinding.findMany({ where: { workspaceId: WS1 } });
    expect(findings.length).toBeGreaterThan(0);
  });

  it("enforces typed relation self-loop, uniqueness and same-Workspace endpoints", async () => {
    const ws2Finding = await prisma.researchFinding.findFirstOrThrow({
      where: { workspaceId: WS2 }
    });

    await expect(
      prisma.findingRelation.create({
        data: {
          workspaceId: WS1,
          fromFindingId: findingId,
          toFindingId: findingId,
          kind: "SUPPORTS",
          createdByNameSnapshot: "Seed"
        }
      })
    ).rejects.toThrow();

    await prisma.findingRelation.create({
      data: {
        workspaceId: WS1,
        fromFindingId: findingId,
        toFindingId: otherFindingId,
        kind: "SUPPORTS",
        provenance: "HUMAN",
        createdByNameSnapshot: "Seed"
      }
    });

    await expect(
      prisma.findingRelation.create({
        data: {
          workspaceId: WS1,
          fromFindingId: findingId,
          toFindingId: otherFindingId,
          kind: "SUPPORTS",
          provenance: "HUMAN",
          createdByNameSnapshot: "Seed"
        }
      })
    ).rejects.toThrow();

    // Human and AI-suggested assertions of the same edge are distinct.
    await prisma.findingRelation.create({
      data: {
        workspaceId: WS1,
        fromFindingId: findingId,
        toFindingId: otherFindingId,
        kind: "SUPPORTS",
        provenance: "AI_SUGGESTED",
        createdByNameSnapshot: "Seed"
      }
    });

    await expect(
      prisma.findingRelation.create({
        data: {
          workspaceId: WS1,
          fromFindingId: findingId,
          toFindingId: ws2Finding.id,
          kind: "RELATED_TO",
          createdByNameSnapshot: "Seed"
        }
      })
    ).rejects.toThrow();
  });
});
