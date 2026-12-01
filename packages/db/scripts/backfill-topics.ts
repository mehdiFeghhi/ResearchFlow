/**
 * P2-T02 — operator entry point for the legacy topic backfill.
 *
 * Defaults to a dry run. Nothing is persisted until `--apply` is supplied.
 * The engine itself is in `packages/db/src/topic-backfill.ts`; this file only
 * parses arguments, streams progress and writes an optional audit report.
 *
 * Examples:
 *   pnpm --filter @paper-viewer/db backfill:topics
 *   pnpm --filter @paper-viewer/db backfill:topics -- --apply
 *   pnpm --filter @paper-viewer/db backfill:topics -- --workspace=ws_id --batch-size=200
 *   pnpm --filter @paper-viewer/db backfill:topics -- --apply --report=/tmp/topic-backfill.json
 */
import { writeFile } from "node:fs/promises";
import { prisma } from "@paper-viewer/db";
import {
  runTopicBackfill,
  type TopicBackfillProgress,
  type TopicBackfillReport
} from "../src/topic-backfill";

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
    if (arg === "--") {
      // pnpm forwards the separator itself when invoked as
      // `pnpm ... backfill:topics -- --dry-run`.
      continue;
    }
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
  console.log(`P2-T02 legacy topic backfill

Usage:
  pnpm --filter @paper-viewer/db backfill:topics [options]

Options:
  --apply                 Persist canonical topics and paper-topic links.
                          Without it the run is a read-only dry run.
  --workspace <id>        Process one workspace instead of every workspace.
  --batch-size <n>        Papers / preference entries per batch (1-500).
  --report <path>         Write the full JSON audit report to a file.
  --help                  Show this message.

The legacy arrays are never modified. Re-running with --apply is safe: the
canonical root name, deterministic slug and composite paper-topic key make the
operation idempotent.
`);
}

function progress(event: TopicBackfillProgress): void {
  switch (event.event) {
    case "workspace_start":
      console.error(`[topic-backfill] workspace ${event.workspaceId}: start`);
      break;
    case "workspace_phase":
      console.error(
        `[topic-backfill] workspace ${event.workspaceId}: ${event.phase} ` +
          `processed=${event.processed} created=${event.createdTopics}`
      );
      break;
    case "workspace_done":
      console.error(
        `[topic-backfill] workspace ${event.workspaceId}: done ` +
          `topics+${event.report.preferencesTopics.createdTopics + event.report.preferencesKeywords.createdTopics + event.report.paperTags.createdTopics} ` +
          `links+${event.report.paperTags.associationsCreated}`
      );
      break;
    case "workspace_failed":
      console.error(`[topic-backfill] workspace ${event.workspaceId}: FAILED ${event.message}`);
      break;
  }
}

function summary(report: TopicBackfillReport): Record<string, unknown> {
  return {
    event: report.event,
    schemaVersion: report.schemaVersion,
    dryRun: report.dryRun,
    workspacesScanned: report.workspacesScanned,
    workspacesProcessed: report.workspacesProcessed,
    workspacesFailed: report.workspacesFailed,
    orphanPreferences: report.orphanPreferences.count,
    orphanWorkspacePapers: report.orphanWorkspacePapers,
    totals: report.totals,
    legacyPreserved: report.legacyPreserved,
    durationMs: report.durationMs
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printHelp();
    return;
  }

  if (!options.apply) {
    console.error(
      "[topic-backfill] DRY RUN — no rows will be written. Re-run with --apply to persist."
    );
  }

  const report = await runTopicBackfill(prisma, {
    dryRun: !options.apply,
    ...(options.workspaceId === undefined ? {} : { workspaceId: options.workspaceId }),
    ...(options.batchSize === undefined ? {} : { batchSize: options.batchSize }),
    onProgress: progress
  });

  if (options.reportPath !== undefined) {
    await writeFile(options.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(JSON.stringify({ ...summary(report), reportPath: options.reportPath }, null, 2));
  } else {
    console.log(JSON.stringify(report, null, 2));
  }

  if (report.workspacesFailed > 0) {
    console.error(
      `[topic-backfill] ${report.workspacesFailed} workspace(s) failed; fix the reported errors and re-run.`
    );
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(
      `[topic-backfill] failed: ${error instanceof Error ? error.message : "unknown error"}`
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
