import { notFound } from "next/navigation";
import { prisma } from "@paper-viewer/db";
import { ActivityReports } from "@/components/activity/activity-reports";
import { listCategories } from "@/lib/activity/service";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function ActivityReportsPage({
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

  const canSeeMembers = context.role === "owner" || context.role === "admin";
  const [categories, projects, tasks, memberships] = await Promise.all([
    listCategories({ workspaceId }),
    prisma.project.findMany({
      where: { workspaceId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      take: 200,
      select: { id: true, name: true }
    }),
    prisma.researchTask.findMany({
      where: { workspaceId },
      orderBy: [{ updatedAt: "desc" }],
      take: 200,
      select: { id: true, title: true, projectId: true }
    }),
    canSeeMembers
      ? prisma.workspaceMembership.findMany({
          where: { workspaceId, status: "ACTIVE" },
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: "asc" }
        })
      : Promise.resolve([])
  ]);

  return (
    <ActivityReports
      workspaceId={workspaceId}
      role={context.role}
      projects={projects}
      tasks={tasks}
      categories={categories}
      members={memberships.map((membership) => ({
        userId: membership.userId,
        name: membership.user.name?.trim() || membership.user.email
      }))}
    />
  );
}
