import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import type { LabelView } from "@/lib/annotation-types";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

const updateLabelSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .transform((color) => color.toLowerCase())
    .optional()
});

function toLabelView(label: { id: string; name: string; color: string; scope: LabelView["scope"] }): LabelView {
  return { id: label.id, name: label.name, color: label.color, scope: label.scope };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "P2002";
}

async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

async function findOwnedLabel(labelId: string, workspaceId: string) {
  const label = await prisma.label.findUnique({ where: { id: labelId } });
  return label && label.workspaceId === workspaceId ? label : null;
}

async function PATCHHandler(request: Request, { params }: { params: Promise<{ labelId: string }> }) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  // Any workspace member may curate labels; they are shared vocabulary, not settings.
  const { labelId } = await params;
  const existing = await findOwnedLabel(labelId, user.workspaceId);
  if (!existing) {
    return Response.json({ error: "Label not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsedInput = updateLabelSchema.safeParse(jsonBody.value);
  if (!parsedInput.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }
  const input = parsedInput.data;
  const data = {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.color === undefined ? {} : { color: input.color })
  };

  try {
    const label = await prisma.label.update({ where: { id: labelId }, data });
    return Response.json({ label: toLabelView(label) });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return Response.json(
        { error: `A ${existing.scope} label named "${input.name ?? existing.name}" already exists` },
        { status: 409 }
      );
    }
    throw error;
  }
}

async function DELETEHandler(_request: Request, { params }: { params: Promise<{ labelId: string }> }) {
  const user = await resolveCurrentUser();
  if (!user) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  // Any workspace member may curate labels; they are shared vocabulary, not settings.
  const { labelId } = await params;
  if (!(await findOwnedLabel(labelId, user.workspaceId))) {
    return Response.json({ error: "Label not found" }, { status: 404 });
  }

  await prisma.label.delete({ where: { id: labelId } });

  return Response.json({ ok: true });
}

export const PATCH = withApiCorrelation(PATCHHandler);
export const DELETE = withApiCorrelation(DELETEHandler);
