import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import {
  ensureLibraryResourceForWorkspacePaper
} from "@paper-viewer/db/library-resources";
import { after } from "next/server";
import { analysisTags, analyzePaperOnDemand, isUniqueViolation } from "@/lib/daily-digest";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { findLibraryDuplicate } from "@/lib/library-dedup";
import { ensurePdfSnapshot } from "@/lib/pdf-snapshot";
import { requireCurrentUser } from "@/lib/auth";
import { canRunDeferredWorkspaceWrite } from "@/lib/background/workspace-guard";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { syncPaperTopicsInTransaction } from "@/lib/paper-topics";

const log = createLogger({ category: "DOCUMENT_INGESTION", subsystem: "INGESTION" });

// The post-save analysis and PDF pinning run in after(), side by side; give
// them the same budget as /analyze.
export const maxDuration = 120;

/**
 * "Save to library": the only way a digest or conference paper becomes a
 * WorkspacePaper. Idempotent — saving twice, or racing another member, still
 * ends with exactly one library row. If the same article already sits in the
 * library under another Paper row (matched by DOI, arXiv id, or normalized
 * title), no second row is created; the response points at the existing one.
 *
 * Saving a paper that was removed revives its archived row, which is what the
 * remove endpoint has always promised and this route never delivered: it saw a
 * row, answered `saved: true`, and changed nothing — leaving the paper stuck
 * out of the library with no way back through the UI.
 */
async function POSTHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;

  // Library authorization comes before the "already saved" shortcut: a visible
  // PRIVATE resource owned by another member must remain indistinguishable from
  // a missing paper, and a saved row without a catalog resource fails closed.
  if (!(await canAccessPaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  // Saving an archived resource is not a lifecycle operation. Restore is an
  // explicit, owner/admin-authorized and audited management action; reviving
  // here would let any member restore another owner's archived resource and
  // would rewrite the saver/date instead of preserving history.
  const existing = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId } },
    select: { state: true }
  });
  if (existing?.state === "visible") {
    return Response.json({ saved: true });
  }
  if (existing?.state === "archived") {
    return Response.json(
      {
        error: "This Library resource is archived. Restore it from the management page.",
        code: "ARCHIVED_RESOURCE"
      },
      { status: 409 }
    );
  }

  const paper = await prisma.paper.findUnique({
    where: { id: paperId },
    select: { title: true, doi: true, arxivId: true }
  });
  if (!paper) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  // Duplicate-article check: the same paper can exist as two Paper rows when
  // sources disagree on identifiers (digest row with an arXiv id, conference
  // row without one). Never let both end up in the library.
  const duplicateId = await findLibraryDuplicate(user.id, user.workspaceId, paper);
  if (duplicateId) {
    return Response.json({ saved: false, duplicate: true, existingPaperId: duplicateId });
  }

  const initialTags = await analysisTags(user.workspaceId, paperId);
  try {
    if (initialTags.length === 0) {
      await prisma.$transaction(async (tx) => {
        await tx.workspacePaper.create({
          data: {
            workspaceId: user.workspaceId,
            paperId,
            importedById: user.id,
            tags: []
          }
        });
        await ensureLibraryResourceForWorkspacePaper(tx, {
          workspaceId: user.workspaceId,
          paperId,
          syncState: true
        });
      });
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.workspacePaper.create({
          data: {
            workspaceId: user.workspaceId,
            paperId,
            importedById: user.id,
            tags: []
          }
        });
        await ensureLibraryResourceForWorkspacePaper(tx, {
          workspaceId: user.workspaceId,
          paperId,
          syncState: true
        });
        await syncPaperTopicsInTransaction(tx, {
          workspaceId: user.workspaceId,
          paperId,
          actorId: user.id,
          newTopicNames: initialTags,
          mode: "replace"
        });
      });
    }
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }
  }

  // Annotations anchor to the pinned copy. A paper saved straight from a list
  // was never opened, so nothing pinned it; doing it now spares its first open
  // in the library the live copy and the "snapshot unavailable" notice.
  after(async () => {
    try {
      // P1-T10-B: re-verify at execution time; the workspace may have been
      // archived/deleted or the paper removed after the response was sent.
      if (!(await canRunDeferredWorkspaceWrite(user.workspaceId, paperId, user.id))) return;
      await ensurePdfSnapshot(paperId, user.workspaceId, user.id);
    } catch (error) {
      log.warn(LOG_EVENTS.STORAGE_UPLOAD_FAILED, {
        message: "PDF snapshot failed after saving a paper",
        workspaceId: user.workspaceId,
        resourceType: "Paper",
        resourceId: paperId,
        error
      });
    }
  });

  // Conference papers arrive with raw metadata only; generate the AI intro
  // once they actually enter the library. Runs after the response so the save
  // button is not held hostage by a long LLM call; digest papers already have
  // an analysis and skip this.
  const analyzed = await prisma.paperAnalysis.findFirst({
    where: { paperId, workspaceId: user.workspaceId },
    select: { id: true }
  });
  if (!analyzed) {
    after(async () => {
      try {
        if (!(await canRunDeferredWorkspaceWrite(user.workspaceId, paperId, user.id))) return;
        await analyzePaperOnDemand(user.workspaceId, paperId);
      } catch (error) {
        log.error(LOG_EVENTS.LLM_REQUEST_FAILED, {
          message: "Post-save paper analysis failed",
          workspaceId: user.workspaceId,
          resourceType: "Paper",
          resourceId: paperId,
          error
        });
      }
    });
  }

  return Response.json({ saved: true });
}

export const POST = withApiCorrelation(POSTHandler);
