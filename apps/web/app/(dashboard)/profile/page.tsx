import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Avatar } from "@/components/avatar";
import { ProfileEditForm } from "@/components/profile-edit-form";
import { getProfileOverview, PROFILE_LOCALES } from "@/lib/profile";
import { getSessionPayload } from "@/lib/session";

const NATIVE_LOCALE: Record<(typeof PROFILE_LOCALES)[number], string> = {
  en: "English",
  zh: "简体中文",
  fa: "فارسی",
  ar: "العربية",
  fr: "Français",
  de: "Deutsch"
};

function formatDate(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  } catch {
    return value;
  }
}

export default async function ProfilePage() {
  const session = await getSessionPayload();
  if (!session?.userId) redirect("/login");
  const overview = await getProfileOverview(session.userId);
  if (!overview) redirect("/login");
  const t = await getTranslations("profile");
  const tNav = await getTranslations("nav");
  const tWorkspace = await getTranslations("workspaceSettings");
  const { user } = overview;
  const displayName = user.name ?? user.email;
  const locale = user.preferredLocale ?? "en";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{t("eyebrow")}</p>
          <h1 className="mt-1 text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-ink" href="/workspaces/new">{t("createWorkspace")}</Link>
          <Link className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:text-ink" href="/settings/providers">{t("providers")}</Link>
        </div>
      </header>

      <section className="min-w-0 rounded-xl border border-border bg-white p-5 shadow-card" data-testid="profile-overview">
        <div className="flex flex-wrap items-center gap-4">
          {user.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt={displayName} className="h-16 w-16 rounded-full border border-border object-cover" src={user.avatarUrl} />
          ) : (
            <Avatar email={user.email} name={user.name} size="lg" />
          )}
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{displayName}</h2>
            <p className="truncate text-sm text-muted" dir="ltr">{user.email}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full border border-success-border bg-success-surface px-2 py-0.5 text-success-deep">
                {user.emailVerifiedAt ? t("emailVerified") : t("emailUnverified")}
              </span>
              <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-muted">
                {user.disabledAt ? t("statusSuspended") : t("statusActive")}
              </span>
              {user.platformRole === "PLATFORM_ADMIN" ? (
                <Link className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-accent hover:underline" href="/admin">
                  {t("platformAdmin")}
                </Link>
              ) : null}
            </div>
          </div>
          <dl className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-2 text-xs sm:ms-auto sm:w-auto">
            <dt className="text-muted">{t("memberSince")}</dt>
            <dd>{formatDate(user.createdAt.toISOString(), locale)}</dd>
            <dt className="text-muted">{t("roleLabel")}</dt>
            <dd>{user.platformRole === "PLATFORM_ADMIN" ? t("platformAdmin") : t("platformUser")}</dd>
          </dl>
        </div>
      </section>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section className="min-w-0 rounded-xl border border-border bg-white p-5 shadow-card">
          <h2 className="text-base font-semibold">{t("editTitle")}</h2>
          <p className="mb-4 mt-1 text-sm text-muted">{t("editSubtitle")}</p>
          <ProfileEditForm
            initial={{
              name: user.name ?? "",
              bio: user.bio ?? "",
              avatarUrl: user.avatarUrl ?? "",
              preferredLocale: user.preferredLocale ?? "",
              timezone: user.timezone,
              weekStartsOn: user.weekStartsOn
            }}
            localeOptions={PROFILE_LOCALES.map((code) => ({ value: code, label: NATIVE_LOCALE[code] }))}
          />
        </section>

        <div className="min-w-0 space-y-5">
          <section className="rounded-xl border border-border bg-white p-5 shadow-card" data-testid="profile-memberships">
            <h2 className="text-base font-semibold">{t("workspacesTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("workspacesSubtitle")}</p>
            {overview.memberships.length === 0 ? (
              <p className="mt-4 text-sm text-muted">{t("noWorkspaces")}</p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-sm">
                {overview.memberships.map((membership) => (
                  <li className="flex items-center justify-between gap-3 py-2" key={membership.id}>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{membership.workspaceName}</p>
                      <p className="text-xs text-muted">{membership.role} · {membership.status} · {membership.workspaceStatus}</p>
                    </div>
                    {membership.workspaceStatus === "ACTIVE" && membership.status === "ACTIVE" ? (
                      <Link className="shrink-0 text-xs text-accent hover:underline" href={`/w/${membership.workspaceId}/journey`}>{t("openWorkspace")}</Link>
                    ) : membership.workspaceStatus === "ARCHIVED" ? (
                      <Link className="shrink-0 text-xs text-accent hover:underline" href={`/w/${membership.workspaceId}/settings`}>{tWorkspace("title")}</Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {overview.invitations.length > 0 ? (
            <section className="rounded-xl border border-border bg-white p-5 shadow-card">
              <h2 className="text-base font-semibold">{t("invitationsTitle")}</h2>
              <ul className="mt-3 divide-y divide-border text-sm">
                {overview.invitations.map((invitation) => (
                  <li className="py-2" key={invitation.id}>
                    <p className="font-medium">{invitation.workspaceName}</p>
                    <p className="text-xs text-muted">{invitation.role} · {t("expires", { date: formatDate(invitation.expiresAt, locale) })}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-xl border border-border bg-white p-5 shadow-card">
            <h2 className="text-base font-semibold">{t("accountActivityTitle")}</h2>
            {overview.recentEvents.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{t("noAccountActivity")}</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {overview.recentEvents.map((event) => (
                  <li className="rounded border border-border/70 bg-surface/50 p-2.5" key={event.id}>
                    <p className="font-medium">{event.action.replaceAll("_", " ")}</p>
                    <p className="mt-0.5 text-muted">{event.workspaceName} · {formatDate(event.createdAt, locale)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <p className="text-xs text-muted">
        <Link className="text-accent hover:underline" href="/settings/general">{t("securitySettings")}</Link>{" "}
        · {tNav("signOut")}: {displayName}
      </p>
    </div>
  );
}
