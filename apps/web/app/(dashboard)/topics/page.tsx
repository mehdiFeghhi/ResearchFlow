import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import type {
  TopicDto,
  TopicHierarchyDto,
  TopicPaperDto,
  TopicRelationDto
} from "@paper-viewer/db/topic-graph";
import { getTopicHierarchy, getWorkspaceHierarchy, listPapersForTopic, listTopicRelations } from "@/lib/topic-service";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { listReadableLibraryPaperIds } from "@/lib/library-access";
import { TopicHierarchyView } from "@/components/topics/topic-hierarchy-view";
import { TopicSubnav } from "@/components/topics/topic-subnav";

export default async function TopicsPage({
  searchParams
}: {
  searchParams: Promise<{ topic?: string; archived?: string }>;
}) {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const t = await getTranslations("topics");
  const { topic: topicParam, archived: archivedParam } = await searchParams;
  const includeArchived = archivedParam === "1";

  let topics: TopicDto[] = [];
  let loadError: string | undefined;
  try {
    const hierarchy = await getWorkspaceHierarchy(prisma, {
      workspaceId: context.workspaceId,
      // One read supplies both the active tree and the archived section; branch
      // expansion itself never issues another request.
      includeArchived: true
    });
    topics = hierarchy.topics;
  } catch {
    loadError = t("loadError");
  }

  let selectedTopic: TopicHierarchyDto | null = null;
  let relations: TopicRelationDto[] = [];
  let papers: TopicPaperDto[] = [];
  let invalidSelection = false;
  if (topicParam) {
    const row = topics.find((topic) => topic.id === topicParam);
    if (!row || (!includeArchived && row.archivedAt !== null)) {
      invalidSelection = true;
    } else {
      try {
        [selectedTopic, relations, papers] = await Promise.all([
          getTopicHierarchy(prisma, {
            workspaceId: context.workspaceId,
            topicId: row.id,
            includeArchived: true
          }),
          listTopicRelations(prisma, {
            workspaceId: context.workspaceId,
            topicId: row.id,
            limit: 500
          }),
          listPapersForTopic(prisma, {
            workspaceId: context.workspaceId,
            topicId: row.id
          }),
        ]);
      } catch {
        invalidSelection = true;
      }
      if (!invalidSelection && papers.length > 0) {
        const readable = new Set(
          await listReadableLibraryPaperIds(context.user.id, context.workspaceId)
        );
        papers = papers.filter((paper) => readable.has(paper.paperId));
      }
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("hierarchyDescription")}</p>
      </div>
      <TopicSubnav active="hierarchy" />
      {!context.writable ? (
        <p role="status" className="rounded border border-border bg-white px-3 py-2 text-sm text-muted">
          {t("archivedWorkspace")}
        </p>
      ) : null}
      <TopicHierarchyView
        workspaceId={context.workspaceId}
        role={context.role}
        writable={context.writable}
        topics={topics}
        selectedTopic={selectedTopic}
        relations={relations}
        papers={papers}
        includeArchived={includeArchived}
        {...(loadError === undefined ? {} : { loadError })}
        invalidSelection={invalidSelection}
      />
    </div>
  );
}
