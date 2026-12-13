import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * P3-T01 upgrade/backfill rehearsal.
 *
 * This test intentionally starts from a pre-P3-T01 shape, seeds a legacy
 * annotation, applies the real migration SQL, and verifies the backfill. It is
 * destructive by design and therefore runs only against a disposable database
 * whose name contains `p3t01_upgrade`, and only when
 * `P3_T01_UPGRADE_DATABASE_URL` is set. `psql` must be on PATH.
 *
 * Preparation:
 *   createdb paper_viewer_p3t01_upgrade_test
 *   DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy
 *   P3_T01_UPGRADE_DATABASE_URL=… pnpm --filter @paper-viewer/db test:visibility-upgrade
 *
 * Run against the full migration history. The current Prisma client expects
 * post-T01 columns such as WorkspacePaper.projectId, and later migrations reuse
 * the Visibility enum on ReadingReport/ResearchFinding. The test therefore
 * removes the T01 shape and those later enum dependents before replaying the
 * real T01 migration; it does not restore them (the database is disposable).
 */
const databaseUrl = process.env.P3_T01_UPGRADE_DATABASE_URL;

function assertDisposableUpgradeDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/p3t01_upgrade/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive upgrade tests against "${databaseName}": the database name must contain "p3t01_upgrade".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("P3_T01_UPGRADE_DATABASE_URL must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) {
  assertDisposableUpgradeDatabase(databaseUrl);
}

const describeDb = databaseUrl ? describe : describe.skip;
const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261126120000_annotation_visibility/migration.sql"
);

let prisma: PrismaClient;
let sequence = 0;

async function seedContext(): Promise<{
  userId: string;
  workspaceId: string;
  paperId: string;
}> {
  sequence += 1;
  const user = await prisma.user.create({
    data: { email: `p3t01-upgrade-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `P3T01 Upgrade ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `P3T01 Upgrade Paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `p3t01-upgrade-source-${sequence}`
    }
  });
  await prisma.workspacePaper.create({ data: { workspaceId: workspace.id, paperId: paper.id } });
  return { userId: user.id, workspaceId: workspace.id, paperId: paper.id };
}

/**
 * Reset the disposable upgrade database to an empty fixture state.
 *
 * `ActivitySessionEvent` is append-only in production. The rehearsal needs an
 * empty database, and TRUNCATE ... CASCADE reaches that table through its
 * Workspace foreign key. Disable only the TRUNCATE guard for this disposable
 * database, then re-enable it immediately. UPDATE/DELETE guards are untouched,
 * and `assertDisposableUpgradeDatabase` guarantees the target is not the
 * application database.
 */
async function resetFixtureTables(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "ActivitySessionEvent" DISABLE TRIGGER "ActivitySessionEvent_no_truncate"'
  );
  try {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "AnnotationLabel", "Comment", "Annotation", "WorkspacePaper", "Paper", "WorkspaceMembership", "Workspace", "User" RESTART IDENTITY CASCADE'
    );
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "ActivitySessionEvent" ENABLE TRIGGER "ActivitySessionEvent_no_truncate"'
    );
  }
}

describeDb("P3-T01 upgrade backfill", () => {
  beforeAll(() => {
    prisma = new PrismaClient({ datasourceUrl: databaseUrl! });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("backfills a legacy annotation to WORKSPACE with sharedAt null and preserves its data", async () => {
    await resetFixtureTables();

    // Simulate the pre-T01 shape.
    await prisma.$executeRawUnsafe('ALTER TABLE "Annotation" DROP COLUMN IF EXISTS "visibility"');
    await prisma.$executeRawUnsafe('ALTER TABLE "Annotation" DROP COLUMN IF EXISTS "sharedAt"');
    // Later phases reuse Visibility on these tables. Remove those dependents so
    // this rehearsal can run against the full, current migration history.
    // ALTER TABLE IF EXISTS keeps the statement a no-op on an older pre-T01 DB.
    await prisma.$executeRawUnsafe(
      'ALTER TABLE IF EXISTS "ReadingReport" DROP COLUMN IF EXISTS "visibility"'
    );
    await prisma.$executeRawUnsafe(
      'ALTER TABLE IF EXISTS "ResearchFinding" DROP COLUMN IF EXISTS "visibility"'
    );
    await prisma.$executeRawUnsafe('DROP TYPE IF EXISTS "Visibility"');

    const context = await seedContext();
    const legacyId = "p3t01-legacy-annotation";
    await prisma.$executeRawUnsafe(
      `INSERT INTO "Annotation"
         ("id", "workspaceId", "paperId", "authorId", "type", "pageNumber",
          "position", "quotedText", "areaImage", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'highlight'::"AnnotationType", $5, $6::jsonb, $7, $8, NOW(), NOW())`,
      legacyId,
      context.workspaceId,
      context.paperId,
      context.userId,
      7,
      JSON.stringify({ boundingRect: { x1: 10, y1: 20, x2: 30, y2: 40, width: 20, height: 20 } }),
      "legacy quote retained",
      "data:image/png;base64,LEGACY"
    );

    const before = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
      'SELECT COUNT(*)::bigint AS count FROM "Annotation"'
    );
    expect(Number(before[0]?.count)).toBe(1);

    const legacyComment = await prisma.comment.create({
      data: {
        workspaceId: context.workspaceId,
        paperId: context.paperId,
        authorId: context.userId,
        body: "legacy comment retained"
      }
    });

    execFileSync("psql", [databaseUrl!, "-v", "ON_ERROR_STOP=1", "-f", migrationPath], {
      stdio: "pipe"
    });

    const rows = await prisma.$queryRawUnsafe<
      Array<{
        visibility: string;
        sharedAt: Date | null;
        quotedText: string;
        areaImage: string;
        pageNumber: number;
        position: unknown;
      }>
    >(
      'SELECT "visibility", "sharedAt", "quotedText", "areaImage", "pageNumber", "position" FROM "Annotation" WHERE "id" = $1',
      legacyId
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]?.visibility).toBe("WORKSPACE");
    expect(rows[0]?.sharedAt).toBeNull();
    expect(rows[0]?.quotedText).toBe("legacy quote retained");
    expect(rows[0]?.areaImage).toBe("data:image/png;base64,LEGACY");
    expect(rows[0]?.pageNumber).toBe(7);
    expect(rows[0]?.position).toEqual({
      boundingRect: { x1: 10, y1: 20, x2: 30, y2: 40, width: 20, height: 20 }
    });

    const after = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
      'SELECT COUNT(*)::bigint AS count FROM "Annotation"'
    );
    expect(Number(after[0]?.count)).toBe(1);

    const comment = await prisma.comment.findUnique({ where: { id: legacyComment.id } });
    expect(comment?.body).toBe("legacy comment retained");

    const created = await prisma.annotation.create({
      data: {
        workspaceId: context.workspaceId,
        paperId: context.paperId,
        authorId: context.userId,
        type: "highlight",
        pageNumber: 1,
        position: {},
        quotedText: "new row"
      }
    });
    expect(created.visibility).toBe("WORKSPACE");
    expect(created.sharedAt).toBeNull();

    const indexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'Annotation' ORDER BY indexname"
    );
    const names = indexes.map((row) => row.indexname);
    expect(names).toContain("Annotation_workspaceId_visibility_authorId_idx");
    expect(names).toContain("Annotation_workspaceId_paperId_visibility_idx");
  });
});
