"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "@/components/toast";

type ConsentView = {
  externalResearchEnabled: boolean;
  updatedAt: string | null;
};

export function ExternalResearchSettingsForm() {
  const t = useTranslations("settingsAgent");
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/settings/agent", { cache: "no-store" });
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as ConsentView;
        if (!cancelled) setEnabled(data.externalResearchEnabled === true);
      } catch {
        if (!cancelled) setError(t("loadFailed"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [t]);

  async function save(next: boolean) {
    if (saving) return;
    setSaving(true);
    setError("");
    const previous = enabled;
    setEnabled(next);
    try {
      const response = await fetch("/api/settings/agent", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ externalResearchEnabled: next })
      });
      const data = (await response.json().catch(() => null)) as (ConsentView & { error?: string }) | null;
      if (!response.ok) {
        setEnabled(previous);
        setError(data?.error ?? t("saveFailed"));
        toast.error(t("saveFailed"));
        return;
      }
      setEnabled(data?.externalResearchEnabled === true);
      toast.success(next ? t("enabledToast") : t("disabledToast"));
    } catch {
      setEnabled(previous);
      setError(t("saveFailed"));
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="mt-6 text-sm text-muted">{t("loading")}</p>;
  }

  return (
    <div className="mt-6 grid gap-4">
      <div className="rounded border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t("toggleLabel")}</p>
            <p className="mt-1 text-xs text-muted">{t("toggleHint")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={t("toggleLabel")}
            disabled={saving}
            onClick={() => void save(!enabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
              enabled ? "bg-accent" : "bg-control"
            } disabled:opacity-60`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                enabled ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>
        <p className="mt-3 text-xs text-muted" dir="auto">
          {t("privacyNotice")}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
