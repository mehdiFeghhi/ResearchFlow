"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { TimeStamp } from "@/components/time-stamp";
import { subscribeResearchTasksChanged } from "@/lib/research-task-events";
import {
  normalizeResearchTaskActivity,
  type RawResearchTaskActivityRow,
  type ResearchTaskActivityItem
} from "@/lib/research-task-activity-contract";

type ActivityPage = {
  activities: RawResearchTaskActivityRow[];
  nextCursor: string | null;
};

/**
 * P4-T05 — recent human ResearchTask activity. This is the in-app assignment
 * notification surface; external email/push was not approved for this task.
 */
export function ResearchTaskActivity({
  currentUserId,
  workspaceId,
  taskId,
  title
}: {
  currentUserId: string;
  /** WF-3A: when both are present, read the Workspace-scoped task history. */
  workspaceId?: string;
  taskId?: string;
  title?: string;
}) {
  const t = useTranslations("researchTaskActivity");
  const [items, setItems] = useState<ResearchTaskActivityItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (nextCursor: string | null, mode: "reset" | "more") => {
    if (mode === "reset") {
      setStatus("loading");
      setItems([]);
      setCursor(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams({ limit: "20" });
      if (!(workspaceId && taskId)) params.set("resourceType", "research_task");
      if (nextCursor) params.set("cursor", nextCursor);
      const endpoint =
        workspaceId && taskId
          ? `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(taskId)}/activity`
          : "/api/activities";
      const response = await fetch(`${endpoint}?${params.toString()}`);
      if (!response.ok) throw new Error("activity load failed");
      const page = (await response.json()) as ActivityPage;
      const normalized = page.activities.map(normalizeResearchTaskActivity);
      setItems((previous) => (mode === "reset" ? normalized : [...previous, ...normalized]));
      setCursor(page.nextCursor);
      setStatus("ready");
    } catch {
      setStatus("error");
    } finally {
      setLoadingMore(false);
    }
  }, [taskId, workspaceId]);

  useEffect(() => {
    void load(null, "reset");
  }, [load]);

  useEffect(() => {
    return subscribeResearchTasksChanged(() => {
      void load(null, "reset");
    });
  }, [load]);

  function labelFor(activity: ResearchTaskActivityItem): string {
    if (activity.type === "RESEARCH_TASK_ASSIGNED") {
      return activity.metadata?.assigneeId === currentUserId
        ? t("assignedToYou")
        : t("assigned");
    }
    return t(activity.type);
  }

  return (
    <section className="rounded border border-border bg-white p-3 shadow-card" data-testid="task-activity">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{title ?? t("title")}</h2>
        <span className="text-[11px] text-muted">{t("description")}</span>
      </div>

      {status === "loading" ? (
        <p role="status" className="mt-2 text-xs text-muted">
          {t("loading")}
        </p>
      ) : status === "error" ? (
        <div role="alert" className="mt-2 space-y-2 text-xs text-danger">
          <p>{t("error")}</p>
          <button
            type="button"
            onClick={() => void load(null, "reset")}
            className="rounded border border-control bg-white px-2 py-1 text-ink"
          >
            {t("retry")}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{t("empty")}</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {items.map((activity) => (
            <li key={activity.id} className="flex flex-wrap items-baseline gap-1.5 text-xs text-ink">
              <span className="font-medium">
                {activity.actor.name || t("unknownActor")}
              </span>
              {activity.actor.formerMember ? (
                <span className="text-muted">({t("formerMember")})</span>
              ) : null}
              <span className="text-muted">{labelFor(activity)}</span>
              <TimeStamp value={activity.createdAt} />
            </li>
          ))}
        </ul>
      )}

      {status === "ready" && cursor ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void load(cursor, "more")}
          className="mt-2 rounded border border-control bg-white px-2 py-1 text-[11px] text-ink disabled:opacity-60"
        >
          {loadingMore ? t("loadingMore") : t("loadMore")}
        </button>
      ) : null}
    </section>
  );
}
