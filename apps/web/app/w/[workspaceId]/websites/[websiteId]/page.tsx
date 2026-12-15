import { notFound } from "next/navigation";
import { WebsiteBrowser } from "@/components/websites/website-browser";
import { getWebsiteDetail, listWebsites } from "@/lib/websites/service";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function WebsiteBrowserPage({
  params
}: {
  params: Promise<{ workspaceId: string; websiteId: string }>;
}) {
  const { workspaceId, websiteId } = await params;
  const context = await getWorkspaceContext({ routeWorkspaceId: workspaceId, allowSessionDefault: false });
  if (!context.ok) notFound();
  const [detail, websites] = await Promise.all([
    getWebsiteDetail({ workspaceId, userId: context.user.id, websiteId }),
    listWebsites(workspaceId)
  ]);
  if (!detail) notFound();
  return (
    <WebsiteBrowser
      initialDetail={detail}
      websites={websites.map((website) => ({
        id: website.id,
        title: website.title,
        domain: website.domain,
        extractionStatus: website.extractionStatus
      }))}
      workspaceId={workspaceId}
      writable={context.writable}
    />
  );
}
