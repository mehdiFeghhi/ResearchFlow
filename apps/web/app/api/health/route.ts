import { withApiCorrelation } from "@/lib/logging/http";
/**
 * Unauthenticated liveness/readiness probe for self-hosted deployments.
 *
 * Deliberately minimal: it reports only generic status flags, never config
 * values, keys, URLs or connection strings. A 503 means the process is up but
 * cannot serve requests (invalid environment or unreachable database).
 * Observability fields are additive and contain no filesystem paths.
 */
import { prisma } from "@paper-viewer/db";
import { getEnv } from "@/lib/env";
import { getAuditSpoolBacklog } from "@/lib/logging/audit-spool";
import { getLogSinkStatus } from "@/lib/logging/sink";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function GETHandler() {
  const checks: {
    env: "ok" | "error";
    database: "ok" | "error";
    logSink: "ok" | "disabled" | "degraded";
    auditSpoolPending: number;
  } = {
    env: "ok",
    database: "ok",
    logSink: "disabled",
    auditSpoolPending: 0
  };

  try {
    getEnv();
  } catch {
    checks.env = "error";
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    checks.database = "error";
  }

  try {
    const sink = getLogSinkStatus();
    checks.logSink = sink.file;
  } catch {
    checks.logSink = "degraded";
  }

  try {
    checks.auditSpoolPending = getAuditSpoolBacklog();
  } catch {
    checks.auditSpoolPending = 0;
  }

  const healthy = checks.env === "ok" && checks.database === "ok";
  const degraded = healthy && checks.auditSpoolPending > 0;
  return Response.json(
    {
      status: !healthy ? "error" : degraded ? "degraded" : "ok",
      checks
    },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}

export const GET = withApiCorrelation(GETHandler);
