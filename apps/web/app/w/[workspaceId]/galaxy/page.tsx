import { notFound } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { GalaxyExplorer } from "@/components/galaxy/galaxy-explorer";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { canViewGalaxyPaper } from "@/lib/galaxy/graph-service";
import {
  parseGalaxyRouteState,
  resolveGalaxyReturnHref
} from "@/lib/galaxy/navigation";

export default async function GalaxyPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const sp = await searchParams;
  const routeState = parseGalaxyRouteState(sp, workspaceId);
  if (routeState.focalPaperId) {
    const allowed = await canViewGalaxyPaper({
      db: prisma,
      userId: context.user.id,
      workspaceId,
      paperId: routeState.focalPaperId
    });
    if (!allowed) notFound();
  }
  const returnHref = resolveGalaxyReturnHref(routeState.origin, workspaceId, {
    currentPaperId: routeState.focalPaperId
  });

  return (
    <GalaxyExplorer
      autoExpand={routeState.autoExpand}
      enteredFromPortal={routeState.enteredFromPortal}
      initialPaperId={routeState.focalPaperId}
      origin={routeState.origin}
      returnHref={returnHref}
      workspaceId={workspaceId}
      workspaceWritable={context.writable}
    />
  );
}
