"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { toast } from "@/components/toast";

type Option = { value: string; label: string };

export function ProfileEditForm({
  initial,
  localeOptions
}: {
  initial: {
    name: string;
    bio: string;
    avatarUrl: string;
    preferredLocale: string;
    timezone: string;
    weekStartsOn: number;
  };
  localeOptions: Option[];
}) {
  const t = useTranslations("profile");
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [bio, setBio] = useState(initial.bio);
  const [avatarUrl, setAvatarUrl] = useState(initial.avatarUrl);
  const [preferredLocale, setPreferredLocale] = useState(initial.preferredLocale);
  const [timezone, setTimezone] = useState(initial.timezone);
  const [weekStartsOn, setWeekStartsOn] = useState(initial.weekStartsOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dirty =
    name !== initial.name ||
    bio !== initial.bio ||
    avatarUrl !== initial.avatarUrl ||
    preferredLocale !== initial.preferredLocale ||
    timezone !== initial.timezone ||
    weekStartsOn !== initial.weekStartsOn;

  function cancel() {
    setName(initial.name);
    setBio(initial.bio);
    setAvatarUrl(initial.avatarUrl);
    setPreferredLocale(initial.preferredLocale);
    setTimezone(initial.timezone);
    setWeekStartsOn(initial.weekStartsOn);
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          bio: bio.trim(),
          avatarUrl: avatarUrl.trim() || null,
          preferredLocale: preferredLocale || null,
          timezone: timezone.trim(),
          weekStartsOn
        })
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? t("saveFailed"));
        return;
      }
      toast.success(t("saved"));
      router.refresh();
    } catch {
      setError(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid min-w-0 gap-4" onSubmit={(event) => void save(event)}>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="profile-name">{t("displayName")}</label>
        <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" id="profile-name" maxLength={80} onChange={(e) => setName(e.target.value)} value={name} />
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="profile-bio">{t("bio")}</label>
        <textarea className="min-h-24 w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" id="profile-bio" maxLength={500} onChange={(e) => setBio(e.target.value)} placeholder={t("bioPlaceholder")} value={bio} />
        <span className="text-xs text-muted">{t("bioCount", { count: bio.length, max: 500 })}</span>
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="profile-avatar">{t("avatarUrl")}</label>
        <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" id="profile-avatar" maxLength={500} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" type="url" value={avatarUrl} />
        <span className="text-xs text-muted">{t("avatarUrlHint")}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="profile-locale">{t("language")}</label>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" id="profile-locale" onChange={(e) => setPreferredLocale(e.target.value)} value={preferredLocale}>
            <option value="">{t("languageSystem")}</option>
            {localeOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="profile-timezone">{t("timezone")}</label>
          <input className="rounded border border-control bg-canvas/60 px-3 py-2 text-sm font-mono" id="profile-timezone" maxLength={64} onChange={(e) => setTimezone(e.target.value)} placeholder="UTC" value={timezone} />
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-medium" htmlFor="profile-week">{t("weekStartsOn")}</label>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" id="profile-week" onChange={(e) => setWeekStartsOn(Number(e.target.value))} value={weekStartsOn}>
            <option value={1}>{t("weekMonday")}</option>
            <option value={0}>{t("weekSunday")}</option>
          </select>
        </div>
      </div>
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded bg-accent px-4 py-2 text-sm font-medium text-accent-contrast disabled:opacity-50" data-testid="profile-save" disabled={busy || !dirty} type="submit">
          {busy ? t("saving") : t("save")}
        </button>
        <button className="rounded border border-border px-4 py-2 text-sm text-muted disabled:opacity-50" disabled={busy || !dirty} onClick={cancel} type="button">
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
