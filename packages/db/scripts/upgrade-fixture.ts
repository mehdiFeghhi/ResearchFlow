/**
 * Upgrade-rehearsal fixture: seed canonical rows before applying remaining
 * migrations, then verify the same rows survived after the upgrade.
 *
 *   tsx scripts/upgrade-fixture.ts   # verify fixture rows on the upgraded schema
 *
 * The baseline rows themselves are inserted with SQL by
 * deploy/scripts/upgrade-rehearsal.sh, because the current Prisma Client selects
 * columns introduced by migrations after the baseline.
 */
import { PrismaClient } from "@prisma/client";

const FIXTURE = {
  email: "m1-upgrade-fixture@example.test",
  passwordHash: "upgrade-fixture-not-a-login",
  workspaceName: "M1 Upgrade Fixture Workspace",
  paperTitle: "M1 Upgrade Fixture Paper",
  source: "test",
  sourceId: "m1-upgrade-fixture"
} as const;

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: FIXTURE.email } });
  const workspace = await prisma.workspace.findFirst({ where: { name: FIXTURE.workspaceName } });
  const membership =
    user && workspace
      ? await prisma.workspaceMembership.findUnique({
          where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } }
        })
      : null;
  const paper = await prisma.paper.findUnique({
    where: { source_sourceId: { source: FIXTURE.source, sourceId: FIXTURE.sourceId } }
  });

  const intact = Boolean(user && workspace && membership && paper);
  const titleIntact = paper?.title === FIXTURE.paperTitle;
  console.log(
    JSON.stringify({
      verified: intact && titleIntact,
      userId: user?.id ?? null,
      workspaceId: workspace?.id ?? null,
      membershipId: membership?.id ?? null,
      paperId: paper?.id ?? null,
      titleIntact
    })
  );
  if (!intact || !titleIntact) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "upgrade fixture failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
