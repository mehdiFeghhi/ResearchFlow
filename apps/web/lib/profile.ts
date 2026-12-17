import { prisma } from "@paper-viewer/db";
import { isAppLocale, locales, type AppLocale } from "@/i18n/config";
import { isThemePreference } from "@/lib/theme";
import type { Prisma } from "@prisma/client";

const MAX_NAME = 80;
const MAX_BIO = 500;
const MAX_AVATAR_URL = 500;

export type ProfileOverview = Awaited<ReturnType<typeof getProfileOverview>>;

function safeAvatarUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString().slice(0, MAX_AVATAR_URL) : null;
  } catch {
    return null;
  }
}

function validTimezone(value: string): boolean {
  if (!value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export async function getProfileOverview(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      bio: true,
      avatarUrl: true,
      preferredLocale: true,
      preferredTheme: true,
      timezone: true,
      weekStartsOn: true,
      emailVerifiedAt: true,
      disabledAt: true,
      platformRole: true,
      inferencePolicy: true,
      createdAt: true,
      updatedAt: true
    }
  });
  if (!user) return null;

  const [memberships, invitations, recentEvents] = await Promise.all([
    prisma.workspaceMembership.findMany({
      where: { userId, workspace: { deletedAt: null } },
      include: { workspace: { select: { id: true, name: true, status: true } } },
      orderBy: { createdAt: "asc" }
    }),
    prisma.invitation.findMany({
      where: {
        email: user.email.toLowerCase(),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        workspace: { deletedAt: null, status: "ACTIVE" }
      },
      include: { workspace: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 10
    }),
    prisma.auditEvent.findMany({
      where: {
        OR: [
          { actorId: userId },
          { targetType: "User", targetId: userId },
          { targetType: "User", targetId: user.email }
        ]
      },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        workspaceName: true,
        action: true,
        outcome: true,
        createdAt: true,
        targetType: true
      }
    })
  ]);

  return {
    user: {
      ...user,
      avatarUrl: safeAvatarUrl(user.avatarUrl),
      preferredLocale: isAppLocale(user.preferredLocale ?? undefined) ? (user.preferredLocale as AppLocale) : null,
      preferredTheme: isThemePreference(user.preferredTheme) ? user.preferredTheme : null
    },
    memberships: memberships.map((membership) => ({
      id: membership.id,
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspace.name,
      workspaceStatus: membership.workspace.status,
      role: membership.role,
      status: membership.status,
      joinedAt: membership.createdAt.toISOString()
    })),
    invitations: invitations.map((invitation) => ({
      id: invitation.id,
      workspaceId: invitation.workspaceId,
      workspaceName: invitation.workspace.name,
      role: invitation.role,
      expiresAt: invitation.expiresAt.toISOString()
    })),
    recentEvents: recentEvents.map((event) => ({
      id: event.id,
      workspaceName: event.workspaceName,
      action: event.action,
      outcome: event.outcome,
      targetType: event.targetType,
      createdAt: event.createdAt.toISOString()
    }))
  };
}

export type ProfileUpdateInput = {
  name?: unknown;
  bio?: unknown;
  avatarUrl?: unknown;
  preferredLocale?: unknown;
  preferredTheme?: unknown;
  timezone?: unknown;
  weekStartsOn?: unknown;
};

export type ProfileUpdateResult =
  | { ok: true; profile: NonNullable<Awaited<ReturnType<typeof getProfileOverview>>> }
  | { ok: false; status: number; error: string; code?: string };

export async function updateProfile(userId: string, input: ProfileUpdateInput): Promise<ProfileUpdateResult> {
  const existing = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, bio: true, avatarUrl: true } });
  if (!existing) return { ok: false, status: 401, error: "Authentication required" };

  const data: Prisma.UserUpdateInput = {};
  if (input.name !== undefined) {
    if (typeof input.name !== "string") return { ok: false, status: 400, error: "Invalid name", code: "INVALID_NAME" };
    const name = input.name.trim().slice(0, MAX_NAME);
    data.name = name.length > 0 ? name : null;
  }
  if (input.bio !== undefined) {
    if (typeof input.bio !== "string") return { ok: false, status: 400, error: "Invalid bio", code: "INVALID_BIO" };
    const bio = input.bio.trim();
    if (bio.length > MAX_BIO) return { ok: false, status: 400, error: "Bio is too long", code: "INVALID_BIO" };
    data.bio = bio.length > 0 ? bio : null;
  }
  if (input.avatarUrl !== undefined) {
    if (input.avatarUrl === null || input.avatarUrl === "") {
      data.avatarUrl = null;
    } else if (typeof input.avatarUrl === "string") {
      const raw = input.avatarUrl.trim();
      if (!raw) {
        data.avatarUrl = null;
      } else {
        const safe = safeAvatarUrl(raw);
        if (!safe) return { ok: false, status: 400, error: "Avatar URL must be an https URL", code: "INVALID_AVATAR" };
        data.avatarUrl = safe;
      }
    } else {
      return { ok: false, status: 400, error: "Invalid avatar URL", code: "INVALID_AVATAR" };
    }
  }
  if (input.preferredLocale !== undefined) {
    if (input.preferredLocale === null || input.preferredLocale === "") {
      data.preferredLocale = null;
    } else if (typeof input.preferredLocale === "string" && isAppLocale(input.preferredLocale)) {
      data.preferredLocale = input.preferredLocale;
    } else {
      return { ok: false, status: 400, error: "Unsupported language", code: "INVALID_LOCALE" };
    }
  }
  if (input.preferredTheme !== undefined) {
    if (input.preferredTheme === null || input.preferredTheme === "" || input.preferredTheme === "system") {
      data.preferredTheme = null;
    } else if (isThemePreference(input.preferredTheme) && input.preferredTheme !== "system") {
      data.preferredTheme = input.preferredTheme;
    } else {
      return { ok: false, status: 400, error: "Unsupported appearance", code: "INVALID_THEME" };
    }
  }
  if (input.timezone !== undefined) {
    if (typeof input.timezone !== "string" || !validTimezone(input.timezone.trim())) {
      return { ok: false, status: 400, error: "Invalid timezone", code: "INVALID_TIMEZONE" };
    }
    data.timezone = input.timezone.trim();
  }
  if (input.weekStartsOn !== undefined) {
    const value = Number(input.weekStartsOn);
    if (value !== 0 && value !== 1) {
      return { ok: false, status: 400, error: "weekStartsOn must be 0 or 1", code: "INVALID_WEEK_START" };
    }
    data.weekStartsOn = value;
  }

  if (Object.keys(data).length > 0) {
    await prisma.user.update({ where: { id: userId }, data });
  }
  const profile = await getProfileOverview(userId);
  if (!profile) return { ok: false, status: 404, error: "Profile not found" };
  return { ok: true, profile };
}

export const PROFILE_LOCALES = locales;
