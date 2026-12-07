"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ResearchTaskItem, ResearchTaskPage } from "@/lib/research-task-ui";
import { emitResearchTasksChanged } from "@/lib/research-task-events";

/**
 * WF-3A — dependency management for one task.
 *
 * Search is server-side and bounded; the picker never trusts a loaded page as
 * the only universe of tasks. Every mutation still re-authorizes on the server.
 */
export function TaskDependencyEditor({
  workspaceId,
  task,
  taskBasePath,
  canManage,
  workspaceActive
}: {
  workspaceId: string;
  task: ResearchTaskItem;
  taskBasePath: string;
  canManage: boolean;
  workspaceActive: boolean;
}) {
  const t = useTranslations("researchTasks");
  const tStatus = useTranslations("researchTaskStatus");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ResearchTaskItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const archived = task.archivedAt !== null;
  const readOnly = archived || !workspaceActive;
  const alreadyBlockedBy = useMemo(
    () => new Set(task.blockedBy.map((entry) => entry.task.id)),
    [task.blockedBy]
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (!canManage || readOnly || trimmed === "") {
      setResults([]);
      setSearching(false);
      return;
    }
    const id = ++requestId.current;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: trimmed, limit: "20" });
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/research-tasks?${params.toString()}`
        );
        if (id !== requestId.current) return;
        if (!response.ok) throw new Error("task search failed");
        const page = (await response.json()) as ResearchTaskPage;
        setResults(
          page.items.filter(
            (candidate) =>
              candidate.id !== task.id &&
              candidate.archivedAt === null &&
              !alreadyBlockedBy.has(candidate.id)
          )
        );
      } catch {
        if (id === requestId.current) setResults([]);
      } finally {
        if (id === requestId.current) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [alreadyBlockedBy, canManage, query, readOnly, task.id, workspaceId]);

  function refreshed() {
    emitResearchTasksChanged();
    router.refresh();
  }

  function errorMessage(code: string | undefined): string {
    switch (code) {
      case "TASK_DEPENDENCY_CYCLE":
        return t("dependencyCycle");
      case "TASK_DEPENDENCY_EXISTS":
        return t("dependencyExists");
      case "TASK_DEPENDENCY_SELF":
        return t("dependencySelf");
      case "TASK_ARCHIVED":
        return t("dependencyArchived");
      default:
        return t("dependencyError");
    }
  }

  async function add(dependsOnTaskId: string) {
    if (busy || readOnly) return;
    setBusy(dependsOnTaskId);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/dependencies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dependsOnTaskId })
        }
      );
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setError(errorMessage(data.code));
        return;
      }
      setQuery("");
      setResults([]);
      refreshed();
    } catch {
      setError(t("dependencyError"));
    } finally {
      setBusy(null);
    }
  }

  async function remove(dependencyId: string) {
    if (busy || readOnly) return;
    setBusy(dependencyId);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(task.id)}/dependencies/${encodeURIComponent(dependencyId)}`,
        { method: "DELETE" }
      );
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setError(errorMessage(data.code));
        return;
      }
      refreshed();
    } catch {
      setError(t("dependencyError"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2" data-testid="task-dependencies">
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div>
        <h4 className="text-[11px] font-semibold text-muted">{t("blockedBy")}</h4>
        {task.blockedBy.length === 0 ? (
          <p className="mt-1 text-xs text-muted">{t("noDependencies")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {task.blockedBy.map((entry) => (
              <li className="flex items-center gap-2 text-xs" key={entry.dependencyId}>
                <Link
                  className="min-w-0 flex-1 truncate font-medium text-accent underline underline-offset-2"
                  href={`${taskBasePath}?task=${encodeURIComponent(entry.task.id)}`}
                >
                  {entry.task.title}
                </Link>
                <span className="shrink-0 text-[10px] text-muted">
                  {tStatus(entry.task.status)}
                </span>
                {canManage && !readOnly ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void remove(entry.dependencyId)}
                    className="shrink-0 text-[10px] text-muted underline underline-offset-2 disabled:opacity-60"
                  >
                    {t("removeDependency")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 className="text-[11px] font-semibold text-muted">{t("blocks")}</h4>
        {task.blocks.length === 0 ? (
          <p className="mt-1 text-xs text-muted">{t("noDependencies")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {task.blocks.map((entry) => (
              <li className="flex items-center gap-2 text-xs" key={entry.dependencyId}>
                <Link
                  className="min-w-0 flex-1 truncate font-medium text-accent underline underline-offset-2"
                  href={`${taskBasePath}?task=${encodeURIComponent(entry.task.id)}`}
                >
                  {entry.task.title}
                </Link>
                <span className="shrink-0 text-[10px] text-muted">
                  {tStatus(entry.task.status)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {canManage && !readOnly ? (
        <div className="space-y-1">
          <label className="block text-[11px] text-muted">
            {t("dependencySearch")}
            <input
              value={query}
              maxLength={200}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("dependencySearchPlaceholder")}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-xs text-ink"
            />
          </label>
          {searching ? <p className="text-[11px] text-muted">{t("loading")}</p> : null}
          {!searching && query.trim() !== "" && results.length === 0 ? (
            <p className="text-[11px] text-muted">{t("dependencyNoResults")}</p>
          ) : null}
          {results.length > 0 ? (
            <ul className="space-y-1">
              {results.map((candidate) => (
                <li className="flex items-center gap-2 text-xs" key={candidate.id}>
                  <span className="min-w-0 flex-1 truncate">{candidate.title}</span>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void add(candidate.id)}
                    className="shrink-0 rounded border border-control bg-white px-2 py-0.5 text-[10px] text-ink disabled:opacity-60"
                  >
                    {t("addDependency")}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
