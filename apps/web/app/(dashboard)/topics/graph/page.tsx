import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import type { TopicDto, TopicGraphDto } from "@paper-viewer/db/topic-graph";
import { getTopicGraph, listTopics } from "@/lib/topic-service";
import { getWorkspaceContext } from "@/lib/workspace-context";
import { TopicGraphView } from "@/components/topics/topic-graph-view";
import { TopicSubnav } from "@/components/topics/topic-subnav";
import {
  parseTopicGraphDepth,
  parseTopicGraphNodeLimit,
  parseTopicGraphTypes
} from "@/lib/topic-ui";

export default async function TopicGraphPage({
  searchParams
}: {
  searchParams: Promise<{ root?: string; types?: string; depth?: string; limit?: string }>;
}) {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  const t = await getTranslations("topics");
  const params = await searchParams;
  const depth = parseTopicGraphDepth(params.depth);
  const nodeLimit = parseTopicGraphNodeLimit(params.limit);
  const types = parseTopicGraphTypes(params.types);

  let topics: TopicDto[] = [];
  let graph: TopicGraphDto | null = null;
  let loadError: string | undefined;
  try {
    topics = await listTopics(prisma, { workspaceId: context.workspaceId });
  } catch {
    loadError = t("loadError");
  }

  const root =
    topics.find((topic) => topic.id === params.root) ??
    topics.find((topic) => topic.parentId === null) ??
    topics[0] ??
    null;

  if (root) {
    try {
      graph = await getTopicGraph(prisma, {
        workspaceId: context.workspaceId,
        rootTopicId: root.id,
        depth,
        nodeLimit,
        types,
        // This page is deliberately semantic-only. The hierarchy has its own
        // route and parent-child edges are never drawn here.
        includeHierarchy: false
      });
    } catch {
      loadError = t("loadError");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("graphDescription")}</p>
      </div>
      <TopicSubnav active="graph" />
      {!context.writable ? (
        <p role="status" className="rounded border border-border bg-white px-3 py-2 text-sm text-muted">
          {t("archivedWorkspace")}
        </p>
      ) : null}
      <TopicGraphView
        workspaceId={context.workspaceId}
        role={context.role}
        writable={context.writable}
        currentUserId={context.user.id}
        topics={topics}
        graph={graph}
        rootTopicId={root?.id ?? null}
        types={types}
        depth={depth}
        nodeLimit={nodeLimit}
        {...(loadError === undefined ? {} : { loadError })}
      />
    </div>
  );
}
