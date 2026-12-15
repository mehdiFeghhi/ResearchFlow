import { prisma } from "@paper-viewer/db";
import { WebsiteError } from "./service";

export async function assertWebsiteForSession(workspaceId: string, websiteId: string) {
  const resource = await prisma.websiteResource.findFirst({
    where: { id: websiteId, workspaceId },
    select: { id: true, normalizedUrl: true }
  });
  if (!resource) throw new WebsiteError(404, "NOT_FOUND", "Website not found");
  return resource;
}
