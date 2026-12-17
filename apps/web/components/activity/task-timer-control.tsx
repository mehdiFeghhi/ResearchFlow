"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { formatClock } from "@paper-viewer/core/activity-tracking";
import { useActivity } from "./activity-provider";

/**
 * Task-integrated timer control. Uses the single canonical ActivityProvider so
 * a Task can never start a second parallel timer; elapsed time is server
 * authoritative and survives refresh.
 */
export function TaskTimerControl({
  workspaceId,
  taskId,
  taskTitle,
  canTrack
}: {
  workspaceId: string;
  taskId: string;
  taskTitle: string;
  canTrack: boolean;
}) {
  const t = useTranslations("activity");
  const { session, elapsedSeconds, start, pause, resume, stop, update } = useActivity();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [description, setDescription] = useState(taskTitle);
  const activeForTask = session?.task?.id === taskId;

  useEffect(() => {
    if (activeForTask && session) {
      setDescription(session.description || taskTitle);
    }
  }, [activeForTask, session, taskTitle]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : t("actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (!canTrack) return null;

  return (
    <section
      aria-label={t("taskTimerHeading")}
      className="space-y-2 rounded-md border border-border/70 bg-surface/50 p-2.5"
      data-testid="task-timer-control"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-ink">{t("taskTimerHeading")}</h3>
        {activeForTask && session ? (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              session.state === "RUNNING"
                ? "bg-accent/10 text-accent"
                : "bg-warning-surface text-warning"
            }`}
          >
            {t(`state_${session.state}`)}
          </span>
        ) : null}
      </div>

      {activeForTask && session ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-2xl tabular-nums text-ink" data-testid="task-timer-elapsed">
              {formatClock(elapsedSeconds)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
              {t(`source_${session.source}`)}
            </span>
          </div>
          <label className="block text-[10px] text-muted">
            {t("descriptionLabel")}
            <div className="mt-1 flex gap-1.5">
              <input
                className="h-8 min-w-0 flex-1 rounded-md border border-control/60 bg-canvas/60 px-2 text-xs text-ink"
                data-testid="task-timer-description"
                maxLength={2000}
                onChange={(event) => setDescription(event.target.value)}
                value={description}
              />
              <button
                className="shrink-0 rounded-md border border-border/70 px-2 text-[11px] text-muted hover:text-ink disabled:opacity-50"
                disabled={busy || description.trim() === session.description}
                onClick={() =>
                  void run(async () => {
                    await update({ description: description.trim() || null });
                  })
                }
                type="button"
              >
                {t("taskTimerSave")}
              </button>
            </div>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {session.state === "RUNNING" ? (
              <button
                className="rounded-md border border-border/70 px-2.5 py-1.5 text-xs text-ink hover:bg-surface disabled:opacity-50"
                disabled={busy}
                onClick={() => void run(pause)}
                type="button"
              >
                {t("pause")}
              </button>
            ) : (
              <button
                className="rounded-md border border-border/70 px-2.5 py-1.5 text-xs text-ink hover:bg-surface disabled:opacity-50"
                disabled={busy}
                onClick={() => void run(resume)}
                type="button"
              >
                {t("resume")}
              </button>
            )}
            <button
              className="rounded-md bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-contrast disabled:opacity-50"
              disabled={busy}
              onClick={() => void run(() => stop())}
              type="button"
            >
              {t("stop")}
            </button>
            <Link
              className="ms-auto self-center text-[11px] text-accent hover:underline"
              href={`/w/${workspaceId}/activity?task=${encodeURIComponent(taskId)}`}
            >
              {t("openFilteredJournal")}
            </Link>
          </div>
        </div>
      ) : session ? (
        <div className="space-y-1.5 text-[11px] text-muted">
          <p>
            {t("taskTimerOther", {
              label: session.task?.title ?? session.project?.name ?? (session.description || t("untitled"))
            })}
          </p>
          <Link
            className="inline-flex text-accent hover:underline"
            href={`/w/${workspaceId}/activity`}
          >
            {t("openJournal")}
          </Link>
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted">{t("taskTimerHint")}</p>
          <button
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-contrast hover:opacity-90 disabled:opacity-50"
            data-testid="task-start-timer"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await start({
                  description: taskTitle,
                  taskId,
                  source: "TIMER"
                });
              })
            }
            type="button"
          >
            <span aria-hidden="true">▶</span>
            {t("taskStartTimer")}
          </button>
        </div>
      )}
      {error ? (
        <p className="text-[11px] text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
