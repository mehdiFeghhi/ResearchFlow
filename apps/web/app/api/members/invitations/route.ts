import { withApiCorrelation } from "@/lib/logging/http";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireCurrentUser } from "@/lib/auth";
import { sendTrackedEmail } from "@/lib/email";
import { renderInvitationEmail } from "@/lib/email-templates";
import { getEnv } from "@/lib/env";
import { createInvitation } from "@/lib/invitations";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const invitationSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member"])
});

async function POSTHandler(request: Request) {
  const user = await requireCurrentUser();
  const env = getEnv();

  if (!canManageWorkspaceSettings(user.role)) {
    return new Response("Forbidden", { status: 403 });
  }

  const body = await readFormDataBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const input = invitationSchema.parse({
    email: formData.get("email"),
    role: formData.get("role")
  });

  // P1/D-08: invitations are created through the shared, audited helper. An
  // existing pending invitation for this address is revoked atomically.
  const workspace = await prisma.workspace.findUnique({ where: { id: user.workspaceId } });
  if (!workspace) {
    return new Response("Workspace not found", { status: 404 });
  }
  const { id: invitationId, token } = await createInvitation({
    workspace,
    actor: user,
    email: input.email,
    role: input.role
  });

  const inviteUrl = `${env.APP_URL.replace(/\/+$/, "")}/invite/${token}`;
  const template = renderInvitationEmail({
    locale: "en",
    workspaceName: workspace.name,
    inviterName: user.name ?? user.email,
    role: input.role,
    actionUrl: inviteUrl
  });

  // The email is a convenience on top of the real delivery channel: the
  // redirect below carries the token to the members page, which shows the link
  // for the inviter to pass on. That is what a deployment with no mail
  // provider relies on, and it is why a failed send must not take this
  // redirect down with it — sendEmail reports rather than raises.
  await sendTrackedEmail({
    kind: "INVITATION",
    to: input.email.toLowerCase(),
    workspaceId: workspace.id,
    invitationId,
    locale: "en",
    subject: template.subject,
    html: template.html,
    text: template.text
  });

  redirect(`/settings/members?invitation=${encodeURIComponent(token)}`);
}

export const POST = withApiCorrelation(POSTHandler);
