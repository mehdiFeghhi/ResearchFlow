/**
 * L1a-02 — operator entry point for the LibraryResource backfill.
 *
 * Defaults to a dry run. Nothing is persisted until `--apply` is supplied.
 * The engine lives in `packages/db/src/library-resources.ts`.
 *
 * Examples:
 *   pnpm --filter @paper-viewer/db backfill:library-resources
 *   pnpm --filter @paper-viewer/db backfill:library-resources -- --apply
 *   pnpm --filter @paper-viewer/db backfill:library-resources -- --workspace=ws_id --batch-size=200
 *   pnpm --filter @paper-viewer/db backfill:library-resources -- --apply --report=/tmp/library-backfill.json
 */
import { writeFile } from "node:fs/promises";
import { prisma } from "@paper-viewer/db";
import {
  runLibraryResourceBackfill,
  type LibraryResourceBackfillReport
} from "../src/library-resources";

interface CliOptions {
  apply: boolean;
  workspaceId?: string;
  batchSize?: number;
  reportPath?: string;
  help: boolean;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { apply: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--apply" || arg === "--execute") {
      options.apply = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.apply = false;
      continue;
    }
    if (arg === "--workspace" || arg.startsWith("--workspace=")) {
      const value = arg === "--workspace" ? argv[++index] : arg.slice("--workspace=".length);
      if (!value) throw new Error("--workspace requires a workspace id.");
      options.workspaceId = value;
      continue;
    }
    if (arg === "--batch-size" || arg.startsWith("--batch-size=")) {
      const value = arg === "--batch-size" ? argv[++index] : arg.slice("--batch-size=".length);
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error("--batch-size requires a positive integer.");
      }
      options.batchSize = parsed;
      continue;
    }
    if (arg === "--report" || arg.startsWith("--report=")) {
      const value = arg === "--report" ? argv[++index] : arg.slice("--report=".length);
      if (!value) throw new Error("--report requires a file path.");
      options.reportPath = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp(): void {
  console.log(`L1a-02 LibraryResource backfill

Usage:
  pnpm --filter @paper-viewer/db backfill:library-resources [options]

Options:
  --apply                 Persist LibraryResource rows. Without it, dry run.
  --workspace <id>        Process one workspace instead of every workspace.
  --batch-size <n>        WorkspacePaper rows per transaction (1-500).
  --report <path>         Write the full JSON report.
  --help                  Show this message.

The backfill never overwrites existing LibraryResource metadata or ownership.
It refuses to write if a Paper has no non-blank title; that is a conflict to
investigate, not a value to fabricate.
`);
}

function printReport(report: LibraryResourceBackfillReport): void {
  console.log(
    JSON.stringify(
      {
        ok: report.ok,
        applied: report.applied,
        workspaceId: report.workspaceId,
        workspacePapers: report.workspacePapers,
        resourcesBefore: report.resourcesBefore,
        resourcesAfter: report.resourcesAfter,
        created: report.created,
        alreadyPresent: report.alreadyPresent,
        missingBefore: report.missingBefore,
        missingAfter: report.missingAfter,
        stateMismatchesBefore: report.stateMismatchesBefore,
        stateMismatchesAfter: report.stateMismatchesAfter,
        scanned: report.scanned,
        conflicts: report.conflicts,
        conflictsTruncated: report.conflictsTruncated
      },
      null,
      2
    )
  );
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const report = await runLibraryResourceBackfill(prisma, {
    apply: options.apply,
    workspaceId: options.workspaceId,
    batchSize: options.batchSize
  });

  printReport(report);
  if (options.reportPath) {
    await writeFile(options.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`report written to ${options.reportPath}`);
  }

  if (!report.ok) {
    process.exitCode = 1;
  }
}

main()
  .finally(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
