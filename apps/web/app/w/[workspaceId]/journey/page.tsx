import { notFound } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { JourneyExperience } from "@/components/journey/journey-experience";
import { listJourneySnapshot } from "@/lib/journey";
import { getWorkspaceContext } from "@/lib/workspace-context";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function JourneyPage({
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
  let journeyId = first(sp.journeyId)?.trim() || undefined;
  const layoutScope = first(sp.layout) === "personal" ? "personal" : "shared";
  if (!journeyId) {
    const pathId = first(sp.path)?.trim();
    if (pathId) {
      const pathRow = await prisma.journeyPath.findFirst({
        where: { id: pathId, workspaceId },
        select: { journeyId: true }
      });
      if (pathRow) journeyId = pathRow.journeyId;
    }
  }

  const snapshot = await listJourneySnapshot({
    workspaceId,
    viewer: { id: context.user.id, role: context.role },
    workspaceWritable: context.writable,
    ...(journeyId ? { journeyId } : {}),
    layoutScope
  });

  return <JourneyExperience initialSnapshot={snapshot} />;
}
