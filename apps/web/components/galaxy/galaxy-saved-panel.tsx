"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { GalaxyExplorationDto } from "@/lib/galaxy/dto";

export function GalaxySavedPanel({
  workspaceId,
  focalPaperId,
  expandedPaperIds,
  filters,
  onOpenSession
}: {
  workspaceId: string;
  focalPaperId: string | null;
  expandedPaperIds: readonly string[];
  filters: Record<string, unknown>;
  onOpenSession: (session: GalaxyExplorationDto) => void;
}) {
  const t = useTranslations("galaxy");
  const [sessions, setSessions] = useState<GalaxyExplorationDto[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"saved" | "error" | null>(null);

  async function load() {
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/galaxy/sessions`, {
        headers: { accept: "application/json" }
      });
      if (!response.ok) return;
      const payload = (await response.json()) as { sessions: GalaxyExplorationDto[] };
      setSessions(payload.sessions);
    } catch {
      // Non-critical panel; existing list remains.
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  async function save() {
    if (!focalPaperId || !name.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/galaxy/sessions`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          focalPaperId,
          expandedPaperIds: [...expandedPaperIds],
          filters
        })
      });
      if (!response.ok) throw new Error("save failed");
      setName("");
      setMessage("saved");
      await load();
    } catch {
      setMessage("error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/galaxy/sessions/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      await load();
    } catch {
      // Keep list; a retry is harmless.
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3" data-testid="galaxy-saved-panel">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
        {t("sessionsTitle")}
      </h2>
      {focalPaperId ? (
        <div className="mt-2 space-y-1.5 rounded-md border border-border/50 bg-surface/40 p-2">
          <p className="text-[11px] font-medium text-muted">{t("sessionsSave")}</p>
          <div className="flex gap-1.5">
            <input
              aria-label={t("sessionsNamePlaceholder")}
              className="h-8 min-w-0 flex-1 rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink placeholder:text-muted/60 focus:border-accent/50"
              onChange={(event) => setName(event.target.value)}
              placeholder={t("sessionsNamePlaceholder")}
              value={name}
            />
            <button
              className="h-8 shrink-0 rounded-md bg-accent px-2.5 text-[11px] font-semibold text-accent-contrast disabled:opacity-50"
              data-testid="galaxy-session-save"
              disabled={busy || !name.trim()}
              onClick={() => void save()}
              type="button"
            >
              {busy ? t("sessionsSaving") : t("sessionsSaveButton")}
            </button>
          </div>
          {message ? (
            <p
              className={`text-[11px] ${message === "saved" ? "text-accent" : "text-danger"}`}
              role="status"
            >
              {message === "saved" ? t("sessionsSaved") : t("sessionsError")}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="mt-3 space-y-1.5">
        {sessions.length === 0 ? (
          <p className="text-[11px] text-muted/80">{t("sessionsEmpty")}</p>
        ) : (
          sessions.map((session) => (
            <div
              className="flex items-start justify-between gap-2 rounded-md border border-border/50 bg-surface/40 p-2"
              key={session.id}
            >
              <button
                className="min-w-0 flex-1 text-start"
                data-testid={`galaxy-session-${session.id}`}
                onClick={() => onOpenSession(session)}
                type="button"
              >
                <span className="block truncate text-[11px] font-medium text-ink">{session.name}</span>
                <span className="mt-0.5 block truncate text-[11px] text-muted">
                  {session.focalTitle ?? session.focalPaperId}
                </span>
              </button>
              <button
                aria-label={t("sessionsDelete")}
                className="shrink-0 rounded border border-border/60 px-1.5 py-0.5 text-[11px] text-muted hover:border-danger-border hover:text-danger"
                onClick={() => void remove(session.id)}
                type="button"
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
