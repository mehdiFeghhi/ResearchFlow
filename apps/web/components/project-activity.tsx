"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { TimeStamp } from "@/components/time-stamp";
import { subscribeProjectChanged } from "@/lib/project-events";

type ProjectActivityItem = {
  id: string;
  type: string;
  actor: { id: string | null; name: string; formerMember: boolean };
  metadata: Record<string, string | number | boolean | null> | null;
  createdAt: string;
};

type ProjectActivityPage = {
  activities: ProjectActivityItem[];
  nextCursor: string | null;
  limit: number;
};

/**
 * Project Manager V1 — bounded Project Activity feed.
 *
 * The server re-verifies the route Workspace and Project. Metadata is already
 * normalized to ids/field names by the endpoint.
 */
export function ProjectActivity({
  workspaceId,
  projectId,
  title
}: {
  workspaceId: string;
  projectId: string;
  title?: string;
}) {
  const t = useTranslations("projectActivity");
  const [items, setItems] = useState<ProjectActivityItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(
    async (nextCursor: string | null, mode: "reset" | "more") => {
      const seq = ++requestSeq.current;
      if (mode === "reset") {
        setStatus("loading");
        setItems([]);
        setCursor(null);
      } else {
        setLoadingMore(true);
      }
      try {
        const params = new URLSearchParams({ limit: "20" });
        if (nextCursor) params.set("cursor", nextCursor);
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/activity?${params.toString()}`
        );
        if (!response.ok) throw new Error("activity failed");
        const page = (await response.json()) as ProjectActivityPage;
        if (seq !== requestSeq.current) return;
        setItems((previous) => (mode === "reset" ? page.activities : [...previous, ...page.activities]));
        setCursor(page.nextCursor);
        setStatus("ready");
      } catch {
        if (seq === requestSeq.current) setStatus("error");
      } finally {
        if (seq === requestSeq.current) setLoadingMore(false);
      }
    },
    [projectId, workspaceId]
  );

  useEffect(() => {
    void load(null, "reset");
  }, [load]);

  useEffect(() => {
    return subscribeProjectChanged((detail) => {
      if (detail.workspaceId !== workspaceId || detail.projectId !== projectId) return;
      // Re-read the server feed after a successful mutation. Activity remains
      // server-authored, ordered and paginated; nothing is fabricated locally.
      void load(null, "reset");
    });
  }, [load, projectId, workspaceId]);

  function labelFor(item: ProjectActivityItem): string {
    const key = item.type as Parameters<typeof t>[0];
    try {
      return t(key);
    } catch {
      return item.type;
    }
  }

  return (
    <section className="rounded border border-border bg-white p-3 shadow-card" data-testid="project-activity">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-ink">{title ?? t("title")}</h2>
        <span className="text-[11px] text-muted">{t("description")}</span>
      </div>

      {status === "loading" ? (
        <p role="status" className="mt-2 text-xs text-muted">{t("loading")}</p>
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
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-baseline gap-1.5 text-xs text-ink">
              <span className="font-medium">{item.actor.name || t("unknownActor")}</span>
              {item.actor.formerMember ? (
                <span className="text-[10px] text-muted">({t("formerMember")})</span>
              ) : null}
              <span className="text-muted">{labelFor(item)}</span>
              <span className="text-[10px] text-muted">
                <TimeStamp value={item.createdAt} />
              </span>
            </li>
          ))}
        </ul>
      )}

      {cursor ? (
        <button
          type="button"
          className="mt-2 rounded border border-border px-2 py-1 text-xs disabled:opacity-50"
          disabled={loadingMore}
          onClick={() => void load(cursor, "more")}
        >
          {loadingMore ? t("loading") : t("loadMore")}
        </button>
      ) : null}
    </section>
  );
}
