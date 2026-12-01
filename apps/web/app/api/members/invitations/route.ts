import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireCurrentUser } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { getEnv } from "@/lib/env";
import { createInvitation } from "@/lib/invitations";

const invitationSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member"])
});

export async function POST(request: Request) {
  const user = await requireCurrentUser();
  const env = getEnv();

  if (!canManageWorkspaceSettings(user.role)) {
    return new Response("Forbidden", { status: 403 });
  }

  const formData = await request.formData();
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
  const { token } = await createInvitation({
    workspace,
    actor: user,
    email: input.email,
    role: input.role
  });

  const inviteUrl = `${env.APP_URL}/invite/${token}`;

  // The email is a convenience on top of the real delivery channel: the
  // redirect below carries the token to the members page, which shows the link
  // for the inviter to pass on. That is what a deployment with no mail
  // provider relies on, and it is why a failed send must not take this
  // redirect down with it — sendEmail reports rather than raises.
  await sendEmail({
    to: input.email.toLowerCase(),
    subject: `You're invited to join Paper Viewer`,
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h2>You're invited to Paper Viewer</h2>
        <p><strong>${user.name ?? user.email}</strong> invited you to join their research workspace as <strong>${input.role}</strong>.</p>
        <p>Click the link below to create your account and join:</p>
        <p><a href="${inviteUrl}" style="display: inline-block; background: #256f8f; color: white; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 500;">Join workspace</a></p>
        <p style="color: #657386; font-size: 14px;">This invitation expires in 7 days.</p>
        <p style="color: #657386; font-size: 12px;">If the button doesn't work, copy this link:<br/>${inviteUrl}</p>
      </div>
    `
  });

  redirect(`/settings/members?invitation=${encodeURIComponent(token)}`);
}
