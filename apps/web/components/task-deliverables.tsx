"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  canWithdrawTaskDeliverable,
  type TaskDeliverableKindValue
} from "@paper-viewer/core/research-tasks";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import type {
  DeliverableAnchorOptions,
  ResearchTaskDeliverablePage,
  ResearchTaskItem,
  TaskDeliverableItem
} from "@/lib/research-task-ui";
import { emitResearchTasksChanged, subscribeResearchTasksChanged } from "@/lib/research-task-events";
import { TaskDeliverableForm, WithdrawDeliverableButton } from "./task-deliverable-controls";

/**
 * WF-3A remediation — complete, paginated deliverable history for one task.
 * Records beyond the first page remain discoverable and withdrawable through
 * the same canonical route. The component is keyed by task ID by its parent and
 * also guards async completions against a changed selection.
 */
export function TaskDeliverables({
  workspaceId,
  task,
  viewerId,
  role,
  anchors,
  initialPage,
  canSubmit,
  readOnly,
  isCreator
}: {
  workspaceId: string;
  task: ResearchTaskItem;
  viewerId: string;
  role: WorkspaceRole;
  anchors: DeliverableAnchorOptions;
  initialPage: ResearchTaskDeliverablePage;
  canSubmit: boolean;
  readOnly: boolean;
  isCreator: boolean;
}) {
  const t = useTranslations("researchTasks");
  const tKind = useTranslations("deliverableKind");
  const router = useRouter();
  const [items, setItems] = useState<TaskDeliverableItem[]>(initialPage.items);
  const [cursor, setCursor] = useState<string | null>(initialPage.nextCursor);
  const [total, setTotal] = useState(initialPage.total);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const currentTaskIdRef = useRef(task.id);
  const previousTaskIdRef = useRef(task.id);
  currentTaskIdRef.current = task.id;

  useEffect(() => {
    if (previousTaskIdRef.current === task.id) return;
    previousTaskIdRef.current = task.id;
    setItems(initialPage.items);
    setCursor(initialPage.nextCursor);
    setTotal(initialPage.total);
    setLoadingMore(false);
    setError(false);
  }, [initialPage, task.id]);

  const reloadFirstPage = useCallback(async () => {
    const targetTaskId = task.id;
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/deliverables?limit=20`
      );
      if (!response.ok) throw new Error("deliverables reload failed");
      const page = (await response.json()) as ResearchTaskDeliverablePage;
      if (targetTaskId !== currentTaskIdRef.current) return;
      setItems(page.items);
      setCursor(page.nextCursor);
      setTotal(page.total);
      setError(false);
    } catch {
      if (targetTaskId === currentTaskIdRef.current) setError(true);
    }
  }, [task.id, workspaceId]);

  useEffect(() => {
    return subscribeResearchTasksChanged(() => {
      void reloadFirstPage();
    });
  }, [reloadFirstPage]);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    const targetTaskId = task.id;
    setLoadingMore(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/deliverables?limit=20&cursor=${encodeURIComponent(cursor)}`
      );
      if (!response.ok) throw new Error("deliverable page failed");
      const page = (await response.json()) as ResearchTaskDeliverablePage;
      if (targetTaskId !== currentTaskIdRef.current) return;
      setItems((previous) => {
        const seen = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setCursor(page.nextCursor);
      setTotal(page.total);
    } catch {
      if (targetTaskId === currentTaskIdRef.current) setError(true);
    } finally {
      if (targetTaskId === currentTaskIdRef.current) setLoadingMore(false);
    }
  }

  function refreshed() {
    emitResearchTasksChanged({ source: "detail", taskId: task.id });
    if (task.id === currentTaskIdRef.current) router.refresh();
  }

  const showing =
    total > items.length ? t("showingCount", { shown: items.length, total }) : null;

  return (
    <div className="space-y-2" data-testid="task-deliverables">
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {t("deliverableError")}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p className="text-xs text-muted">{t("noDeliverables")}</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((deliverable) => {
            const canWithdraw =
              deliverable.status === "ACTIVE" &&
              !readOnly &&
              canWithdrawTaskDeliverable(
                role,
                deliverable.submittedBy.id === viewerId,
                isCreator
              );
            return (
              <li
                className={`rounded border border-border p-2 text-xs ${
                  deliverable.status === "WITHDRAWN" ? "bg-surface text-muted" : ""
                }`}
                key={deliverable.id}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-sm bg-surface px-1 py-0.5 text-[10px] font-medium text-muted">
                    {tKind(deliverable.kind as TaskDeliverableKindValue)}
                  </span>
                  {deliverable.status === "WITHDRAWN" ? (
                    <span className="text-[10px] text-muted">{t("withdrawn")}</span>
                  ) : null}
                  {canWithdraw ? (
                    <WithdrawDeliverableButton
                      workspaceId={workspaceId}
                      taskId={task.id}
                      deliverableId={deliverable.id}
                      onWithdrawn={() => {
                        void reloadFirstPage();
                        refreshed();
                      }}
                    />
                  ) : null}
                </div>
                {deliverable.text ? (
                  <p className="mt-1 whitespace-pre-line">{deliverable.text}</p>
                ) : null}
                {deliverable.paper ? (
                  <Link
                    className="mt-1 inline-block text-accent underline underline-offset-2"
                    href={`/papers/${encodeURIComponent(deliverable.paper.id)}?workspaceId=${encodeURIComponent(workspaceId)}`}
                  >
                    {deliverable.paper.title}
                  </Link>
                ) : null}
                {deliverable.annotation ? (
                  <p className="mt-1 text-muted">
                    {deliverable.annotation.paperTitle}
                    {deliverable.annotation.quotedText
                      ? ` · “${deliverable.annotation.quotedText.slice(0, 120)}”`
                      : ""}
                  </p>
                ) : null}
                {deliverable.topic ? (
                  <p className="mt-1 text-muted">{deliverable.topic.name}</p>
                ) : null}
                <p className="mt-1 text-[10px] text-muted">
                  {t("submittedBy", { name: deliverable.submittedBy.name })} ·{" "}
                  {deliverable.submittedAt.slice(0, 10)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {showing ? <p className="text-[10px] text-muted">{showing}</p> : null}
      {cursor ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void loadMore()}
          className="rounded border border-control bg-white px-2 py-0.5 text-[10px] text-ink disabled:opacity-60"
        >
          {loadingMore ? t("loadingMore") : t("loadMore")}
        </button>
      ) : null}
      {canSubmit && !readOnly ? (
        <TaskDeliverableForm key={task.id} workspaceId={workspaceId} task={task} anchors={anchors} />
      ) : null}
    </div>
  );
}
