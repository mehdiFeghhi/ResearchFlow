import { withApiCorrelation } from "@/lib/logging/http";
import { DEFAULT_ANNOTATION_LABELS } from "@paper-viewer/core/labels";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  checkAuthAttempt,
  clientIp,
  rateLimitedResponse,
  recordAuthFailure
} from "@/lib/auth/rate-limit";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { AUTH_FORM_MAX_BYTES } from "@/lib/http/body-limits";
import { BCRYPT_COST, MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { setSession } from "@/lib/session";

const bootstrapSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH)
});

async function POSTHandler(request: Request) {
  const existingOwner = await prisma.workspaceMembership.findFirst({
    where: { role: "owner", status: "ACTIVE", workspace: { deletedAt: null } }
  });

  if (existingOwner) {
    redirect("/login");
  }

  const body = await readFormDataBody(request, { maxBytes: AUTH_FORM_MAX_BYTES });
  if (!body.ok) return bodyErrorResponse(body);
  const formData = body.value;
  const parsed = bootstrapSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password")
  });

  const attempt = {
    ip: clientIp(request),
    account: parsed.success ? parsed.data.email.toLowerCase() : "invalid-payload"
  };
  const limit = checkAuthAttempt(attempt);
  if (!limit.allowed) {
    return rateLimitedResponse(limit.retryAfterSeconds);
  }

  if (!parsed.success) {
    recordAuthFailure(attempt);
    redirect("/bootstrap?error=1");
  }
  const input = parsed.data;

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

  // Most likely failure is a duplicate email; the form gets a generic retry
  // message instead of a raw 500. User, workspace and OWNER membership are one
  // transaction so a failure cannot leave a workspace without an attribution
  // or a user without a membership.
  const created = await prisma
    .$transaction(async (tx) => {
      // Two first-run requests can both pass the pre-check above. Serialize the
      // authoritative check and the writes on one transaction-scoped lock, then
      // re-check inside the transaction so a second request cannot create a
      // second initial OWNER.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('researchflow:bootstrap-owner'))`;
      const owner = await tx.workspaceMembership.findFirst({
        where: { role: "owner", status: "ACTIVE", workspace: { deletedAt: null } },
        select: { id: true }
      });
      if (owner) {
        throw new Error("An owner already exists");
      }

      const user = await tx.user.create({
        data: {
          name: input.name,
          email: input.email.toLowerCase(),
          passwordHash,
          emailVerifiedAt: new Date(),
          platformRole: "PLATFORM_ADMIN"
        }
      });
      const workspace = await tx.workspace.create({
        data: {
          name: "Research Team",
          createdById: user.id
        }
      });
      const membership = await tx.workspaceMembership.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          role: "owner",
          status: "ACTIVE"
        }
      });
      return { user, membership };
    })
    .catch(() => null);

  if (!created) {
    recordAuthFailure(attempt);
    redirect("/bootstrap?error=1");
  }

  await prisma.label.createMany({
    data: DEFAULT_ANNOTATION_LABELS.map((label) => ({
      workspaceId: created.membership.workspaceId,
      name: label.name,
      color: label.color,
      scope: "annotation" as const
    })),
    skipDuplicates: true
  });

  await setSession(created.user.id, created.membership.workspaceId);
  redirect("/");
}

export const POST = withApiCorrelation(POSTHandler);
