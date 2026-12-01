/**
 * Unauthenticated liveness/readiness probe for self-hosted deployments.
 *
 * Deliberately minimal: it reports only generic status flags, never config
 * values, keys, URLs or connection strings. A 503 means the process is up but
 * cannot serve requests (invalid environment or unreachable database).
 */
import { prisma } from "@paper-viewer/db";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const checks: { env: "ok" | "error"; database: "ok" | "error" } = { env: "ok", database: "ok" };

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

  const healthy = checks.env === "ok" && checks.database === "ok";
  return Response.json(
    { status: healthy ? "ok" : "error", checks },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
