import { redirect } from "next/navigation";
import { ResearchTaskActivity } from "@/components/research-task-activity";
import { ResearchTaskPanel } from "@/components/research-task-panel";
import { LibraryReferenceOverview } from "@/components/library-reference-overview";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { loadResearchTaskAnchorOptions } from "@/lib/research-task-anchors";

/**
 * P4-T01/T04 — human research tasks. Tenancy is resolved server-side; the
 * client receives only the authoritative workspace id, user id and role.
 *
 * P4-T04 anchor options are loaded here (bounded, visibility-filtered) rather
 * than trusting a client-supplied paper/topic/annotation id or adding a new
 * options endpoint.
 */
export default async function TasksPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const anchorOptions = await loadResearchTaskAnchorOptions({
    workspaceId: context.workspaceId,
    viewerId: context.user.id
  });

  return (
    <div className="space-y-4">
      <ResearchTaskActivity currentUserId={context.user.id} />
      <ResearchTaskPanel
        workspaceId={context.workspaceId}
        currentUserId={context.user.id}
        role={context.role}
        workspaceActive={context.writable}
        anchorOptions={anchorOptions}
      />
      <LibraryReferenceOverview
        workspaceId={context.workspaceId}
        viewerId={context.user.id}
        kind="task"
      />
    </div>
  );
}
