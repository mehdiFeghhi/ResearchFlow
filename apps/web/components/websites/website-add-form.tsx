"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

export function WebsiteAddForm({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("websites");
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim() })
      });
      const body = (await response.json().catch(() => null)) as { error?: string; websiteId?: string } | null;
      if (!response.ok || !body?.websiteId) {
        setError(body?.error ?? t("addFailed"));
        return;
      }
      router.push(`/w/${workspaceId}/websites/${body.websiteId}`);
      router.refresh();
    } catch {
      setError(t("addFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-2" onSubmit={(event) => void submit(event)}>
      <label className="text-sm font-medium" htmlFor="website-url">{t("addLabel")}</label>
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-0 flex-1 rounded border border-control bg-canvas/60 px-3 py-2 text-sm"
          data-testid="website-url-input"
          dir="ltr"
          id="website-url"
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://example.org/article"
          required
          type="url"
          value={url}
        />
        <button
          className="rounded bg-accent px-4 py-2 text-sm font-medium text-accent-contrast disabled:opacity-60"
          data-testid="website-add-submit"
          disabled={busy || !url.trim()}
          type="submit"
        >
          {busy ? t("adding") : t("add")}
        </button>
      </div>
      <p className="text-xs text-muted">{t("addHint")}</p>
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
    </form>
  );
}
