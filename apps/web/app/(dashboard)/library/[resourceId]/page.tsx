import { notFound, redirect } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { resolveLibraryCatalogResource } from "@/lib/library-catalog";

/**
 * L1a-05 — thin authorized bridge from the Library catalog to the existing
 * paper workspace/reader.
 *
 * This route deliberately renders no document and exposes no metadata before
 * authorization:
 *   1. the server resolves the active Workspace context;
 *   2. the authoritative L1a-03 resolver authorizes the LibraryResource;
 *   3. L1a-05's WORKSPACE-only release gate rejects PRIVATE/TASK resources;
 *   4. the required WorkspacePaper association is verified;
 *   5. the existing `/papers/[paperId]` workspace enforces paper/document
 *      authorization and renders the canonical PDF reader.
 *
 * `?from=library` keeps the Library tab highlighted and gives the paper page's
 * BackButton the correct fallback when there is no history to return to.
 */
export default async function LibraryResourcePage({
  params
}: {
  params: Promise<{ resourceId: string }>;
}) {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) notFound();

  const { resourceId } = await params;
  if (!resourceId) notFound();

  const result = await resolveLibraryCatalogResource({
    userId: context.user.id,
    workspaceId: context.workspaceId,
    resourceId
  });
  // Unknown, cross-Workspace, PRIVATE, TASK_PARTICIPANTS and missing-association
  // resources all take the same established not-found path.
  if (!result.ok) notFound();

  redirect(`/papers/${result.paperId}?from=library`);
}
