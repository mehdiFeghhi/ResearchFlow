import { notFound } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import type {
  ActivityReviewStatusValue,
  ActivitySourceValue
} from "@paper-viewer/core/activity-tracking";
import { ActivityWorkspace } from "@/components/activity/activity-workspace";
import { listActivities, listAssignedTasks, getDashboard, listCategories } from "@/lib/activity/service";
import { getWorkspaceContext } from "@/lib/workspace-context";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ActivityPage({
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
  const fromKey = first(sp.from);
  const toKey = first(sp.to);
  const from = fromKey ? new Date(`${fromKey}T00:00:00.000Z`) : undefined;
  const toExclusive = toKey
    ? new Date(new Date(`${toKey}T00:00:00.000Z`).getTime() + 86_400_000)
    : undefined;
  const sourceRaw = first(sp.source);
  const reviewRaw = first(sp.review);
  const source =
    sourceRaw === "TIMER" || sourceRaw === "MANUAL" || sourceRaw === "CONTEXT_ASSISTED"
      ? (sourceRaw as ActivitySourceValue)
      : undefined;
  const reviewStatus =
    reviewRaw === "PENDING_REVIEW" || reviewRaw === "CONFIRMED"
      ? (reviewRaw as ActivityReviewStatusValue)
      : undefined;

  const [categories, projects, assignedTasks, initialPage, initialDashboard] =
    await Promise.all([
      listCategories({ workspaceId }),
      prisma.project.findMany({
        where: { workspaceId, archived: false },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        take: 200,
        select: { id: true, name: true, archived: true }
      }),
      listAssignedTasks({
        workspaceId,
        viewer: context.user,
        role: context.role
      }),
      listActivities({
        workspaceId,
        viewer: context.user,
        role: context.role,
        filters: {
          ...(from ? { from } : {}),
          ...(toExclusive ? { toExclusive } : {}),
          ...(first(sp.project) ? { projectId: first(sp.project)! } : {}),
          ...(first(sp.task) ? { taskId: first(sp.task)! } : {}),
          ...(first(sp.category) ? { categoryId: first(sp.category)! } : {}),
          ...(source ? { source } : {}),
          ...(reviewStatus ? { reviewStatus } : {}),
          limit: 25
        }
      }),
      getDashboard({
        workspaceId,
        viewer: context.user,
        role: context.role,
        timezone: "UTC"
      })
    ]);

  return (
    <ActivityWorkspace
      workspaceId={workspaceId}
      currentUserId={context.user.id}
      role={context.role}
      writable={context.writable}
      initialCategories={categories}
      initialProjects={projects}
      initialAssignedTasks={assignedTasks}
      initialPage={initialPage}
      initialDashboard={initialDashboard}
      initialFilters={{
        ...(fromKey ? { from: fromKey } : {}),
        ...(toKey ? { to: toKey } : {}),
        ...(first(sp.project) ? { projectId: first(sp.project)! } : {}),
        ...(first(sp.task) ? { taskId: first(sp.task)! } : {}),
        ...(first(sp.category) ? { categoryId: first(sp.category)! } : {}),
        ...(source ? { source } : {}),
        ...(reviewStatus ? { reviewStatus } : {})
      }}
    />
  );
}
