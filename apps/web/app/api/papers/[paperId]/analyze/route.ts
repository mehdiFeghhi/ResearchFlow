import { prisma } from "@paper-viewer/db";
import { analyzePaperOnDemand } from "@/lib/daily-digest";
import { requireCurrentUser } from "@/lib/auth";
import { bindLogContext } from "@/lib/logging/context";
import { withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

// An LLM analysis of one paper takes tens of seconds — sometimes minutes —
// which the default function time limit cannot accommodate. Production runs
// were hard-killed at the previous 120s ceiling while the model was still
// writing, so the client saw a failure for an analysis that never persisted.
export const maxDuration = 300;

/** How much of a provider's complaint is worth putting in front of a reader. */
const MAX_REASON_LENGTH = 200;

function describeFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // `AbortSignal.timeout` reports itself as "signal timed out", which says
  // nothing about what was waiting; name the thing that ran long instead.
  if (error instanceof Error && error.name === "TimeoutError") {
    return "the model did not answer in time";
  }
  return message.slice(0, MAX_REASON_LENGTH) || "unknown error";
}

async function analyzeHandler(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;
  const startedAt = Date.now();
  bindLogContext({
    userId: user.id,
    workspaceId: user.workspaceId,
    resourceType: "Paper",
    resourceId: paperId,
    operation: "analyzePaper"
  });

  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Paper analysis denied: paper is not accessible in this workspace",
      outcome: "DENIED"
    });
    return Response.json({ error: "not found" }, { status: 404 });
  }

  // `regenerate: true` (the ⋮ menu on the Intro card) runs the analysis again
  // and replaces the existing one; the plain call keeps its first-writer-wins
  // behaviour. The body is optional — the original generate button sends none.
  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = (jsonBody.value ?? {}) as { regenerate?: boolean };
  const regenerate = body.regenerate === true;

  const workspacePaper = await prisma.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: {
        workspaceId: user.workspaceId,
        paperId
      }
    }
  });

  if (!workspacePaper) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  // Two teammates clicking Generate at once (or a click racing the digest
  // pipeline) must not produce duplicate analyses; the second caller gets the
  // existing one for free. A regeneration skips this — an existing analysis is
  // its precondition, not a reason to stop.
  if (!regenerate) {
    const existing = await prisma.paperAnalysis.findFirst({
      where: { workspaceId: user.workspaceId, paperId },
      select: { id: true }
    });
    if (existing) {
      return Response.json({ ok: true, existing: true });
    }
  }

  let generated: boolean;
  try {
    generated = await analyzePaperOnDemand(user.workspaceId, paperId, { replace: regenerate });
  } catch (error) {
    log.error(LOG_EVENTS.LLM_REQUEST_FAILED, {
      message: "On-demand paper analysis failed",
      durationMs: Date.now() - startedAt,
      error,
      metadata: { regenerate }
    });
    // The reason travels to the client, not just to the platform log nobody
    // reading this app can open: a rate limit, a timed-out model and a rejected
    // request all look identical from "please try again", and only one of them
    // is worth trying again. Capped because a provider's error body can be
    // enormous, and it is going into a toast.
    return Response.json({ error: describeFailure(error) }, { status: 502 });
  }

  log.info(LOG_EVENTS.LLM_REQUEST_COMPLETED, {
    message: generated ? "On-demand paper analysis completed" : "Paper had no analysable source",
    durationMs: Date.now() - startedAt,
    outcome: generated ? "SUCCESS" : "PARTIAL",
    metadata: { regenerate, generated }
  });

  // `generated: false` is not an error: the paper carries no abstract and no
  // readable PDF, so there was nothing to write an intro from. The client stops
  // waiting and explains that, rather than polling for an analysis that will
  // never appear.
  return Response.json({ ok: true, generated });
}

export const POST = withRequestLogging(analyzeHandler, {
  route: "/api/papers/[paperId]/analyze",
  operation: "analyzePaper"
});
