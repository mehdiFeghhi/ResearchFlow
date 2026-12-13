import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { truncateDisposableFixture } from "../../../test-support/truncate-fixtures";

/**
 * P3-T01 database behaviour tests.
 *
 * These need a disposable PostgreSQL database with the full migration history
 * applied. They are skipped unless `P3_T01_TEST_DATABASE_URL` is set, so the
 * default unit-test job stays database-free.
 *
 *   dropdb --if-exists paper_viewer_p3t01_test && createdb paper_viewer_p3t01_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T01_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:visibility-db
 */
const databaseUrl = process.env.P3_T01_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test|p3_t01/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive visibility tests against "${databaseName}": the database name must contain "test" or "p3_t01".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P3_T01_TEST_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;

let prisma: PrismaClient;
let sequence = 0;

async function seedPaperContext(): Promise<{
  userId: string;
  workspaceId: string;
  paperId: string;
}> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `p3t01-user-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P3T01 Workspace ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `P3T01 Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p3t01-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  return { userId: user.id, workspaceId: workspace.id, paperId: paper.id };
}

function annotationData(context: {
  userId: string;
  workspaceId: string;
  paperId: string;
}) {
  return {
    workspaceId: context.workspaceId,
    paperId: context.paperId,
    authorId: context.userId,
    type: "highlight" as const,
    pageNumber: 3,
    position: { boundingRect: { x1: 1, y1: 2, x2: 3, y2: 4, width: 2, height: 2 } },
    quotedText: "legacy quote",
    areaImage: "data:image/png;base64,AAAA"
  };
}

describeDb("P3-T01 annotation visibility database invariants", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  beforeEach(async () => {
    await truncateDisposableFixture(
      prisma,
      'TRUNCATE TABLE "AnnotationLabel", "Comment", "Annotation", "WorkspacePaper", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("defaults new annotations to WORKSPACE with a null sharedAt", async () => {
    const context = await seedPaperContext();
    const annotation = await prisma.annotation.create({ data: annotationData(context) });

    expect(annotation.visibility).toBe("WORKSPACE");
    expect(annotation.sharedAt).toBeNull();
  });

  it("stores PERSONAL and an explicit sharedAt without changing other fields", async () => {
    const context = await seedPaperContext();
    const sharedAt = new Date("2026-11-26T12:00:00.000Z");
    const annotation = await prisma.annotation.create({
      data: { ...annotationData(context), visibility: "PERSONAL", sharedAt }
    });

    expect(annotation.visibility).toBe("PERSONAL");
    expect(annotation.sharedAt?.toISOString()).toBe(sharedAt.toISOString());
    expect(annotation.quotedText).toBe("legacy quote");
    expect(annotation.areaImage).toBe("data:image/png;base64,AAAA");
    expect(annotation.pageNumber).toBe(3);
    expect(annotation.position).toEqual({
      boundingRect: { x1: 1, y1: 2, x2: 3, y2: 4, width: 2, height: 2 }
    });
  });

  it("exposes the approved enum labels in PostgreSQL", async () => {
    const rows = await prisma.$queryRawUnsafe<Array<{ enumlabel: string }>>(
      'SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = \'Visibility\' ORDER BY e.enumsortorder'
    );
    expect(rows.map((row) => row.enumlabel)).toEqual(["PERSONAL", "WORKSPACE"]);
  });

  it("enforces the column nullability and default at the database level", async () => {
    const rows = await prisma.$queryRawUnsafe<
      Array<{ column_name: string; is_nullable: string; udt_name: string; column_default: string | null }>
    >(
      `SELECT column_name, is_nullable, udt_name, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'Annotation'
         AND column_name IN ('visibility', 'sharedAt')
       ORDER BY column_name`
    );

    const byName = new Map(rows.map((row) => [row.column_name, row]));
    expect(byName.get("visibility")).toMatchObject({
      is_nullable: "NO",
      udt_name: "Visibility"
    });
    expect(byName.get("visibility")?.column_default).toContain("WORKSPACE");
    expect(byName.get("sharedAt")).toMatchObject({
      is_nullable: "YES",
      udt_name: "timestamp"
    });
    expect(byName.get("sharedAt")?.column_default).toBeNull();
  });

  it("creates both approved visibility indexes", async () => {
    const rows = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Annotation' ORDER BY indexname"
    );
    const names = rows.map((row) => row.indexname);
    expect(names).toContain("Annotation_workspaceId_visibility_authorId_idx");
    expect(names).toContain("Annotation_workspaceId_paperId_visibility_idx");
    expect(names).toContain("Annotation_workspaceId_paperId_idx");
  });

  it("preserves the existing annotation creation shape used by the API", async () => {
    const context = await seedPaperContext();
    const annotation = await prisma.annotation.create({
      data: {
        ...annotationData(context),
        labels: { create: [] }
      }
    });

    expect(annotation.id).toBeTruthy();
    expect(annotation.visibility).toBe("WORKSPACE");
    expect(annotation.sharedAt).toBeNull();
  });
});
