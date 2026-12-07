"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ResearchTaskDeliverableForm } from "./research-task-deliverable-form";
import { emitResearchTasksChanged } from "@/lib/research-task-events";
import type { DeliverableAnchorOptions, ResearchTaskItem } from "@/lib/research-task-ui";

/** WF-3A — deliverable submission wrapper scoped to the Workspace surface. */
export function TaskDeliverableForm({
  workspaceId,
  task,
  anchors
}: {
  workspaceId: string;
  task: ResearchTaskItem;
  anchors: DeliverableAnchorOptions;
}) {
  const router = useRouter();

  function refreshed() {
    emitResearchTasksChanged({ source: "detail", taskId: task.id });
    router.refresh();
  }

  return (
    <ResearchTaskDeliverableForm
      workspaceId={workspaceId}
      taskId={task.id}
      anchors={anchors}
      onTaskUpdated={refreshed}
    />
  );
}

/** WF-3A — withdraw one submitted deliverable. */
export function WithdrawDeliverableButton({
  workspaceId,
  taskId,
  deliverableId,
  onWithdrawn
}: {
  workspaceId: string;
  taskId: string;
  deliverableId: string;
  onWithdrawn?: () => void;
}) {
  const t = useTranslations("researchTasks");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function withdraw() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(taskId)}/deliverables/${encodeURIComponent(deliverableId)}/withdraw`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }
      );
      if (!response.ok) {
        setError(true);
        return;
      }
      if (onWithdrawn) {
        onWithdrawn();
      } else {
        emitResearchTasksChanged({ source: "detail", taskId });
        router.refresh();
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void withdraw()}
        className="text-[10px] text-muted underline underline-offset-2 disabled:opacity-60"
      >
        {t("withdrawDeliverable")}
      </button>
      {error ? (
        <span role="alert" className="text-[10px] text-danger">
          {t("deliverableError")}
        </span>
      ) : null}
    </span>
  );
}
