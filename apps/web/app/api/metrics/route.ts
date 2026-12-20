import { withApiCorrelation } from "@/lib/logging/http";
/**
 * M12 — minimal Prometheus text endpoint for a self-hosted deployment.
 *
 * Access is bearer-token protected. When METRICS_TOKEN is unset the route
 * returns 404 rather than exposing operational state anonymously. Labels are
 * fixed enums only (status names); no user, workspace, path or secret is ever
 * exported.
 *
 * Counters are process-local and reset on restart. Gauges that matter for
 * alerting (queue depth, run states, backup freshness) are read from
 * PostgreSQL/disk on every scrape.
 */
import { readFile } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import { getEnv } from "@/lib/env";
import { getAuditSpoolBacklog } from "@/lib/logging/audit-spool";
import { counterSnapshot } from "@/lib/observability/counters";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function authorized(request: Request): boolean {
  const expected = process.env.METRICS_TOKEN ?? "";
  if (expected.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  const supplied = header.slice(prefix.length);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function line(name: string, value: number, labels?: Record<string, string>): string {
  if (!labels || Object.keys(labels).length === 0) return `${name} ${value}`;
  const rendered = Object.entries(labels)
    .map(([key, item]) => `${key}="${item.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`)
    .join(",");
  return `${name}{${rendered}} ${value}`;
}

async function backupAgeSeconds(): Promise<number | null> {
  const path =
    process.env.BACKUP_STATUS_FILE ?? "/var/lib/researchflow/backups/last-success.json";
  try {
    const body = JSON.parse(
      await readFile(/* turbopackIgnore: true */ path, "utf8")
    ) as { completedAt?: string };
    if (!body.completedAt) return null;
    return Math.max(0, (Date.now() - new Date(body.completedAt).getTime()) / 1000);
  } catch {
    return null;
  }
}

async function GETHandler(request: Request) {
  if (!authorized(request)) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }

  let envOk = 1;
  try {
    getEnv();
  } catch {
    envOk = 0;
  }

  let dbOk = 1;
  const taskByStatus: Record<string, number> = {};
  const runByStatus: Record<string, number> = {};
  try {
    await prisma.$queryRaw`SELECT 1`;
    const tasks = await prisma.backgroundTask.groupBy({ by: ["status"], _count: { _all: true } });
    for (const row of tasks) taskByStatus[row.status] = row._count._all;
    const runs = await prisma.agentRun.groupBy({ by: ["status"], _count: { _all: true } });
    for (const row of runs) runByStatus[row.status] = row._count._all;
  } catch {
    dbOk = 0;
  }

  let spool = 0;
  try {
    spool = getAuditSpoolBacklog();
  } catch {
    spool = 0;
  }

  const counters = counterSnapshot();
  const backupAge = await backupAgeSeconds();
  const lines: string[] = [
    "# HELP researchflow_up Process and configuration health (1 = ok).",
    "# TYPE researchflow_up gauge",
    line("researchflow_up", envOk),
    "# HELP researchflow_database_up PostgreSQL connectivity (1 = ok).",
    "# TYPE researchflow_database_up gauge",
    line("researchflow_database_up", dbOk),
    "# HELP researchflow_audit_spool_pending Audit events waiting to be flushed.",
    "# TYPE researchflow_audit_spool_pending gauge",
    line("researchflow_audit_spool_pending", spool),
    "# HELP researchflow_backup_age_seconds Seconds since the last successful backup.",
    "# TYPE researchflow_backup_age_seconds gauge",
    line("researchflow_backup_age_seconds", backupAge ?? -1),
    "# HELP researchflow_http_requests_total Requests handled by instrumented routes.",
    "# TYPE researchflow_http_requests_total counter",
    line("researchflow_http_requests_total", counters.http_requests_total),
    line("researchflow_http_4xx_total", counters.http_4xx_total),
    line("researchflow_http_5xx_total", counters.http_5xx_total),
    line("researchflow_auth_failures_total", counters.auth_failures_total),
    line("researchflow_auth_rate_limited_total", counters.auth_rate_limited_total),
    "# HELP researchflow_background_tasks Background tasks by status.",
    "# TYPE researchflow_background_tasks gauge"
  ];
  for (const status of ["PENDING", "QUEUED", "RUNNING", "FAILED"]) {
    lines.push(line("researchflow_background_tasks", taskByStatus[status] ?? 0, { status }));
  }
  lines.push(
    "# HELP researchflow_agent_runs Agent runs by status.",
    "# TYPE researchflow_agent_runs gauge"
  );
  for (const status of ["QUEUED", "RUNNING", "WAITING_APPROVAL", "FAILED", "PAUSED"]) {
    lines.push(line("researchflow_agent_runs", runByStatus[status] ?? 0, { status }));
  }

  return new Response(`${lines.join("\n")}\n`, {
    status: 200,
    headers: {
      "content-type": "text/plain; version=0.0.4; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

export const GET = withApiCorrelation(GETHandler);
