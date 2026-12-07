"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type {
  ResearchTaskDependencyDirection,
  ResearchTaskDependencyPage,
  ResearchTaskDependencySummary,
  ResearchTaskItem,
  ResearchTaskPage
} from "@/lib/research-task-ui";
import { emitResearchTasksChanged } from "@/lib/research-task-events";

function mergeDependencies(
  existing: readonly ResearchTaskDependencySummary[],
  incoming: readonly ResearchTaskDependencySummary[]
): ResearchTaskDependencySummary[] {
  const seen = new Set(existing.map((item) => item.dependencyId));
  const merged = [...existing];
  for (const item of incoming) {
    if (seen.has(item.dependencyId)) continue;
    seen.add(item.dependencyId);
    merged.push(item);
  }
  return merged;
}

/**
 * WF-3A remediation — entity-bound dependency management with explicit pages.
 *
 * Both directions are paginated independently. The embedded task summary is no
 * longer treated as a complete list; totals and load-more controls make every
 * dependency discoverable. Mutations capture the task ID they started from and
 * cannot retarget a newly selected task.
 */
export function TaskDependencyEditor({
  workspaceId,
  task,
  taskBasePath,
  blockedByPage,
  blocksPage,
  canManage,
  workspaceActive
}: {
  workspaceId: string;
  task: ResearchTaskItem;
  taskBasePath: string;
  blockedByPage: ResearchTaskDependencyPage;
  blocksPage: ResearchTaskDependencyPage;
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
  const [blockedBy, setBlockedBy] = useState<ResearchTaskDependencySummary[]>(
    blockedByPage.items
  );
  const [blockedCursor, setBlockedCursor] = useState<string | null>(
    blockedByPage.nextCursor
  );
  const [blockedTotal, setBlockedTotal] = useState(blockedByPage.total);
  const [blocks, setBlocks] = useState<ResearchTaskDependencySummary[]>(blocksPage.items);
  const [blocksCursor, setBlocksCursor] = useState<string | null>(blocksPage.nextCursor);
  const [blocksTotal, setBlocksTotal] = useState(blocksPage.total);
  const requestId = useRef(0);
  const currentTaskIdRef = useRef(task.id);
  const previousTaskIdRef = useRef(task.id);
  const operationIdRef = useRef(0);
  currentTaskIdRef.current = task.id;

  const archived = task.archivedAt !== null;
  const readOnly = archived || !workspaceActive;
  const alreadyBlockedBy = useMemo(
    () => new Set(blockedBy.map((entry) => entry.task.id)),
    [blockedBy]
  );

  useEffect(() => {
    const taskChanged = previousTaskIdRef.current !== task.id;
    if (taskChanged) {
      previousTaskIdRef.current = task.id;
      operationIdRef.current += 1;
      requestId.current += 1;
      setBlockedBy(blockedByPage.items);
      setBlockedCursor(blockedByPage.nextCursor);
      setBlockedTotal(blockedByPage.total);
      setBlocks(blocksPage.items);
      setBlocksCursor(blocksPage.nextCursor);
      setBlocksTotal(blocksPage.total);
      setQuery("");
      setResults([]);
      setSearching(false);
      setBusy(null);
      setError(null);
      return;
    }
    // A server refresh after a panel mutation changes the totals. Reset only
    // when the collection actually changed, so a status refresh does not throw
    // away an already-loaded later page.
    if (blockedByPage.total !== blockedTotal) {
      setBlockedBy(blockedByPage.items);
      setBlockedCursor(blockedByPage.nextCursor);
      setBlockedTotal(blockedByPage.total);
    }
    if (blocksPage.total !== blocksTotal) {
      setBlocks(blocksPage.items);
      setBlocksCursor(blocksPage.nextCursor);
      setBlocksTotal(blocksPage.total);
    }
  }, [blockedByPage, blockedTotal, blocksPage, blocksTotal, task.id]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!canManage || readOnly || trimmed === "") {
      requestId.current += 1;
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

  function refreshed(targetTaskId: string) {
    emitResearchTasksChanged({ source: "detail", taskId: targetTaskId });
    if (targetTaskId === currentTaskIdRef.current) router.refresh();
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

  async function loadPage(
    targetTaskId: string,
    direction: ResearchTaskDependencyDirection,
    cursor: string | null
  ): Promise<ResearchTaskDependencyPage> {
    const params = new URLSearchParams({ direction, limit: "20" });
    if (cursor) params.set("cursor", cursor);
    const response = await fetch(
      `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/dependencies?${params.toString()}`
    );
    if (!response.ok) throw new Error("dependency page failed");
    return (await response.json()) as ResearchTaskDependencyPage;
  }

  async function reloadPages(targetTaskId: string) {
    const [blockedPage, blockingPage] = await Promise.all([
      loadPage(targetTaskId, "blockedBy", null),
      loadPage(targetTaskId, "blocks", null)
    ]);
    if (targetTaskId !== currentTaskIdRef.current) return;
    setBlockedBy(blockedPage.items);
    setBlockedCursor(blockedPage.nextCursor);
    setBlockedTotal(blockedPage.total);
    setBlocks(blockingPage.items);
    setBlocksCursor(blockingPage.nextCursor);
    setBlocksTotal(blockingPage.total);
  }

  async function loadMore(direction: ResearchTaskDependencyDirection) {
    if (busy !== null) return;
    const cursor = direction === "blockedBy" ? blockedCursor : blocksCursor;
    if (!cursor) return;
    const targetTaskId = task.id;
    setBusy(`more-${direction}`);
    setError(null);
    try {
      const page = await loadPage(targetTaskId, direction, cursor);
      if (targetTaskId !== currentTaskIdRef.current) return;
      if (direction === "blockedBy") {
        setBlockedBy((previous) => mergeDependencies(previous, page.items));
        setBlockedCursor(page.nextCursor);
        setBlockedTotal(page.total);
      } else {
        setBlocks((previous) => mergeDependencies(previous, page.items));
        setBlocksCursor(page.nextCursor);
        setBlocksTotal(page.total);
      }
    } catch {
      if (targetTaskId === currentTaskIdRef.current) setError(t("dependencyError"));
    } finally {
      if (targetTaskId === currentTaskIdRef.current) setBusy(null);
    }
  }

  async function add(dependsOnTaskId: string) {
    if (busy || readOnly) return;
    const targetTaskId = task.id;
    const operationId = ++operationIdRef.current;
    setBusy(dependsOnTaskId);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/dependencies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dependsOnTaskId })
        }
      );
      if (operationId !== operationIdRef.current) return;
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setError(errorMessage(data.code));
        return;
      }
      await reloadPages(targetTaskId);
      if (operationId !== operationIdRef.current) return;
      setQuery("");
      setResults([]);
      refreshed(targetTaskId);
    } catch {
      if (operationId === operationIdRef.current) setError(t("dependencyError"));
    } finally {
      if (operationId === operationIdRef.current) setBusy(null);
    }
  }

  async function remove(dependencyId: string) {
    if (busy || readOnly) return;
    const targetTaskId = task.id;
    const operationId = ++operationIdRef.current;
    setBusy(dependencyId);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/dependencies/${encodeURIComponent(dependencyId)}`,
        { method: "DELETE" }
      );
      if (operationId !== operationIdRef.current) return;
      const data = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setError(errorMessage(data.code));
        return;
      }
      await reloadPages(targetTaskId);
      if (operationId !== operationIdRef.current) return;
      refreshed(targetTaskId);
    } catch {
      if (operationId === operationIdRef.current) setError(t("dependencyError"));
    } finally {
      if (operationId === operationIdRef.current) setBusy(null);
    }
  }

  function showing(count: number, total: number): string | null {
    return total > count ? t("showingCount", { shown: count, total }) : null;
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
        {blockedBy.length === 0 ? (
          <p className="mt-1 text-xs text-muted">{t("noDependencies")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {blockedBy.map((entry) => (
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
                    {t("removeDependency", { title: entry.task.title })}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {showing(blockedBy.length, blockedTotal) ? (
          <p className="mt-1 text-[10px] text-muted">{showing(blockedBy.length, blockedTotal)}</p>
        ) : null}
        {blockedCursor ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void loadMore("blockedBy")}
            className="mt-1 rounded border border-control bg-white px-2 py-0.5 text-[10px] text-ink disabled:opacity-60"
          >
            {busy === "more-blockedBy" ? t("loadingMore") : t("loadMore")}
          </button>
        ) : null}
      </div>

      <div>
        <h4 className="text-[11px] font-semibold text-muted">{t("blocks")}</h4>
        {blocks.length === 0 ? (
          <p className="mt-1 text-xs text-muted">{t("noDependencies")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {blocks.map((entry) => (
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
        {showing(blocks.length, blocksTotal) ? (
          <p className="mt-1 text-[10px] text-muted">{showing(blocks.length, blocksTotal)}</p>
        ) : null}
        {blocksCursor ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void loadMore("blocks")}
            className="mt-1 rounded border border-control bg-white px-2 py-0.5 text-[10px] text-ink disabled:opacity-60"
          >
            {busy === "more-blocks" ? t("loadingMore") : t("loadMore")}
          </button>
        ) : null}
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
