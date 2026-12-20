import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isUniqueViolation } from "@/lib/daily-digest";
import { acceptInvitationForUser } from "@/lib/invitations";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { getSessionPayload, setSession, setSessionDefaultWorkspace } from "@/lib/session";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const acceptInvitationSchema = z.object({
  name: z.string().min(1),
  password: z.string(),
  confirmPassword: z.string()
});

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Accepts an invitation for either a brand-new user (create account + membership)
 * or an already-authenticated user (membership only — never a second account).
 * Spent, revoked, expired and mismatched invitations all use the same generic
 * redirect so the endpoint cannot be used to enumerate accounts.
 */
async function POSTHandler(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const back = `/invite/${encodeURIComponent(token)}`;

  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { workspace: { select: { status: true, deletedAt: true } } }
  });
  if (
    !invitation ||
    invitation.acceptedAt ||
    invitation.revokedAt ||
    invitation.expiresAt.getTime() <= Date.now() ||
    invitation.workspace.deletedAt !== null ||
    invitation.workspace.status !== "ACTIVE"
  ) {
    redirect(back);
  }

  // Existing-user path: an authenticated, matching address joins the workspace.
  const session = await getSessionPayload();
  if (session?.userId) {
    const existing = await prisma.user.findUnique({ where: { id: session.userId } });
    if (existing && existing.email.toLowerCase() === invitation.email.toLowerCase()) {
      const result = await acceptInvitationForUser({ token, user: existing });
      if (!result.ok) {
        redirect(`${back}?error=${result.reason}`);
      }
      await setSessionDefaultWorkspace(result.workspaceId);
      redirect("/");
    }
    redirect(`${back}?error=taken`);
  }

  // New-user path: validate the form and create the account first, then use the
  // shared acceptance routine so both paths emit identical audit/activity rows.
  const body = await readFormDataBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const parsed = acceptInvitationSchema.safeParse({
    name: formData.get("name"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword")
  });
  if (!parsed.success) {
    redirect(`${back}?error=invalid`);
  }
  const { name, password, confirmPassword } = parsed.data;
  if (password.length < MIN_PASSWORD_LENGTH) {
    redirect(`${back}?error=weak`);
  }
  if (password !== confirmPassword) {
    redirect(`${back}?error=mismatch`);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: invitation.email.toLowerCase(),
        name,
        passwordHash,
        // Accepting a link delivered to this mailbox proves ownership.
        emailVerifiedAt: new Date()
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      redirect(`${back}?error=taken`);
    }
    throw error;
  }

  const result = await acceptInvitationForUser({ token, user });
  if (!result.ok) {
    redirect(`${back}?error=${result.reason}`);
  }
  await setSession(user.id, result.workspaceId);
  redirect("/");
}

export const POST = withApiCorrelation(POSTHandler);
