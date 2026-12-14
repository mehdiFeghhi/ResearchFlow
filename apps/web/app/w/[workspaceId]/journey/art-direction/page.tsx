import { notFound } from "next/navigation";
import { JourneyConceptStudio } from "@/components/journey/journey-concept-studio";
import type { ArtDirection } from "@/components/journey/journey-universe";
import { listJourneySnapshot } from "@/lib/journey";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Art Direction Studio: an isolated exploration surface for the three
 * architectural directions. It reads the same canonical Journey snapshot as the
 * production Journey; switching a concept never changes the data projection.
 */
export default async function JourneyArtDirectionPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ concept?: string; quality?: string }>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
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

  const initialConcept: ArtDirection =
    query.concept === "isfahan" || query.concept === "kashan"
      ? query.concept
      : "tabriz";
  const initialQuality =
    query.quality === "high" || query.quality === "low"
      ? query.quality
      : "auto";

  return (
    <JourneyConceptStudio
      initialConcept={initialConcept}
      initialQuality={initialQuality}
      initialSnapshot={snapshot}
    />
  );
}
