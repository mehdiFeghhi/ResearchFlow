import { prisma } from "@paper-viewer/db";
import { after } from "next/server";
import { analysisTags, analyzePaperOnDemand, isUniqueViolation } from "@/lib/daily-digest";
import { canAccessPaper } from "@/lib/paper-access";
import { findLibraryDuplicate } from "@/lib/library-dedup";
import { ensurePdfSnapshot } from "@/lib/pdf-snapshot";
import { requireCurrentUser } from "@/lib/auth";
import { canRunDeferredWorkspaceWrite } from "@/lib/background/workspace-guard";
import { syncPaperTopicsInTransaction } from "@/lib/paper-topics";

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
export async function POST(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;

  // An archived row is not membership, so it does not short-circuit here; it
  // takes the same path as a first save and is revived at the end.
  const existing = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId } },
    select: { id: true, state: true, tags: true }
  });
  if (existing?.state === "visible") {
    return Response.json({ saved: true });
  }

  if (!(await canAccessPaper(user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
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
  const duplicateId = await findLibraryDuplicate(user.workspaceId, paper);
  if (duplicateId) {
    return Response.json({ saved: false, duplicate: true, existingPaperId: duplicateId });
  }

  if (existing) {
    // Reviving keeps the row id, so the annotations, comments, labels and
    // reading states from before the removal all come back attached. The saver
    // and the date are rewritten because the library shows them side by side as
    // "when this entered the library, and who put it there", and this is that
    // moment; the tags are left alone, since the team may have curated them.
    // P2-T05 still projects those curated tags into canonical links.
    if (existing.tags.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.workspacePaper.update({
          where: { id: existing.id },
          data: { state: "visible", importedById: user.id, createdAt: new Date() }
        });
        await syncPaperTopicsInTransaction(tx, {
          workspaceId: user.workspaceId,
          paperId,
          actorId: user.id,
          newTopicNames: existing.tags,
          mode: "fill"
        });
      });
    } else {
      await prisma.workspacePaper.update({
        where: { id: existing.id },
        data: { state: "visible", importedById: user.id, createdAt: new Date() }
      });
    }
  } else {
    const initialTags = await analysisTags(user.workspaceId, paperId);
    try {
      if (initialTags.length === 0) {
        await prisma.workspacePaper.create({
          data: {
            workspaceId: user.workspaceId,
            paperId,
            importedById: user.id,
            tags: []
          }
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
  }

  // Annotations anchor to the pinned copy. A paper saved straight from a list
  // was never opened, so nothing pinned it; doing it now spares its first open
  // in the library the live copy and the "snapshot unavailable" notice.
  after(async () => {
    try {
      // P1-T10-B: re-verify at execution time; the workspace may have been
      // archived/deleted or the paper removed after the response was sent.
      if (!(await canRunDeferredWorkspaceWrite(user.workspaceId, paperId))) return;
      await ensurePdfSnapshot(paperId, user.workspaceId);
    } catch (error) {
      console.error("[save] pdf snapshot failed", paperId, error);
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
        if (!(await canRunDeferredWorkspaceWrite(user.workspaceId, paperId))) return;
        await analyzePaperOnDemand(user.workspaceId, paperId);
      } catch (error) {
        console.error("[save] post-save analysis failed", paperId, error);
      }
    });
  }

  return Response.json({ saved: true });
}
