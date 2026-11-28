/**
 * P1/D-06c — migrate legacy PUBLIC PDF objects to private, workspace-owned
 * storage and (separately, explicitly gated) revoke the public originals.
 *
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/migrate-legacy-files.ts
 *
 * P1-T12 moved the implementation into `apps/web/lib/legacy-migration.ts` so it
 * can be tested deterministically with mocked providers. This file is only the
 * CLI entry point.
 *
 * The script is idempotent: papers whose global Paper.blobUrl has already been
 * cleared are skipped, legacy S3 keys are content-addressed, and an existing
 * destination is reused only after its bytes and privacy are re-verified.
 *
 * It never prints object URLs or tokens. Legacy source deletion is a separate,
 * explicitly gated operation (`P1_S3_INVALIDATE_LEGACY=true`) and happens only
 * after every required private destination has been verified.
 */
import { prisma } from "@paper-viewer/db";
import { runLegacyMigration } from "../lib/legacy-migration";

async function main(): Promise<void> {
  if (process.env.P1_LEGACY_MIGRATION_CUTOVER !== "true") {
    console.error(
      "[migrate-legacy-files] refusing to run: set P1_LEGACY_MIGRATION_CUTOVER=true and disable " +
        "the snapshot-pruner cron first. Both jobs enumerate the legacy papers/ prefix."
    );
    process.exitCode = 1;
    return;
  }

  const report = await runLegacyMigration({
    s3InvalidateLegacy: process.env.P1_S3_INVALIDATE_LEGACY === "true"
  });

  console.log(
    JSON.stringify({
      event: "legacy_file_migration_complete",
      ...report,
      anonymousStillSucceeds: report.anonymousStillSucceeds.length
    })
  );

  // Legacy sources that remain public are a confidentiality blocker even when
  // the byte migration itself completed. Never let a clean exit imply they are
  // safe to expose.
  if (report.ambiguous > 0 || report.anonymousStillSucceeds.length > 0 || report.legacySourcesPreserved > 0) {
    console.error(
      "[migrate-legacy-files] unresolved ownership, verification or public-access work remains; " +
        "resolve MigrationIssue rows and revoke store-level public access before enabling multi-workspace operation."
    );
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error("[migrate-legacy-files] failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
