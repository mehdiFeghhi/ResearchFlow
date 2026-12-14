import { notFound } from "next/navigation";
import { JourneyExperience } from "@/components/journey/journey-experience";
import { listJourneySnapshot } from "@/lib/journey";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function JourneyPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const snapshot = await listJourneySnapshot({
    workspaceId,
    viewer: { id: context.user.id, role: context.role },
    workspaceWritable: context.writable
  });

  return <JourneyExperience initialSnapshot={snapshot} />;
}
