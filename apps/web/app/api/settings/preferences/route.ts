import { withApiCorrelation } from "@/lib/logging/http";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

async function POSTHandler(request: Request) {
  const user = await requireCurrentUser();

  if (!canManageWorkspaceSettings(user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await readFormDataBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;

  const topics = (formData.get("topics")?.toString() ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const keywords = (formData.get("keywords")?.toString() ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const arxivCategories = (formData.get("arxivCategories")?.toString() ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const excludedTopics = (formData.get("excludedTopics")?.toString() ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const papersPerDay = Math.max(1, Math.min(20, Number(formData.get("papersPerDay")) || 10));

  await prisma.researchPreferences.upsert({
    where: { workspaceId: user.workspaceId },
    update: { topics, keywords, arxivCategories, excludedTopics, papersPerDay },
    create: {
      workspaceId: user.workspaceId,
      topics,
      keywords,
      arxivCategories,
      excludedTopics,
      papersPerDay
    }
  });

  redirect("/settings/preferences");
}

export const POST = withApiCorrelation(POSTHandler);
