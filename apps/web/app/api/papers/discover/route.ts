import { withApiCorrelation } from "@/lib/logging/http";
import { requireCurrentUser } from "@/lib/auth";
import { runDailyDigest } from "@/lib/daily-digest";
import { bindLogContext } from "@/lib/logging/context";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "TASKS_AND_BACKGROUND_JOBS", subsystem: "WORKER" });

export const maxDuration = 300;

/** Leaves 50s of headroom for generating the overview and pushing to Feishu, so the run does not hit maxDuration and get cut off. */
const RUN_BUDGET_MS = 250_000;

async function POSTHandler() {
  const startedAt = Date.now();
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  bindLogContext({ userId: user.id, workspaceId: user.workspaceId, operation: "dailyDigest" });
  log.info(LOG_EVENTS.JOB_STARTED, {
    message: "Manual daily digest started",
    metadata: { trigger: "manual", budgetMs: RUN_BUDGET_MS }
  });

  const result = await runDailyDigest(user.workspaceId, { deadline: Date.now() + RUN_BUDGET_MS });
  const date = new Date().toISOString().slice(0, 10);
  log.info(result.status === "done" || result.status === "partial" ? LOG_EVENTS.JOB_COMPLETED : "JOB_SKIPPED", {
    message: "Manual daily digest finished",
    durationMs: Date.now() - startedAt,
    outcome: result.status === "done" ? "SUCCESS" : result.status === "partial" ? "PARTIAL" : "UNKNOWN",
    metadata: {
      status: result.status,
      processed: "processed" in result ? result.processed : undefined,
      remaining: "remaining" in result ? result.remaining : undefined
    }
  });

  switch (result.status) {
    case "done":
    case "partial":
      return Response.json({
        ok: true,
        date,
        status: result.status,
        discovered: result.processed,
        remaining: result.remaining
      });
    case "skipped_no_new":
      return Response.json({ ok: true, date, discovered: 0, message: "今日无新论文" });
    case "skipped_done":
      return Response.json({ ok: true, date, alreadyDone: true });
    // The scheduled job (or another browser tab) is running today's digest; this
    // is not an error, the frontend just needs to refresh
    case "locked":
      return Response.json({ ok: true, date, running: true });
    default:
      return Response.json({ error: result.message ?? "Daily digest failed" }, { status: 500 });
  }
}

export const POST = withApiCorrelation(POSTHandler);
