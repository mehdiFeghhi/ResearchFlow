"use client";

import React from "react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import type { VisibilityValue } from "@paper-viewer/core/visibility";
import { canShareAnnotation, shareAnnotation } from "@/lib/contribution-ui";
import { toast } from "./toast";

/**
 * P3-T07 — author-only, one-way `PERSONAL → WORKSPACE` control for annotations
 * (T05). The UI mirrors the server gate: a non-author, an already-shared row and
 * an archived workspace receive no actionable control at all. The POST itself
 * is authorized server-side; a denied call is reported, never retried as a
 * different user. There is deliberately no unshare action (D-02d keep deferred).
 */
export function ShareAnnotationButton({
  workspaceId,
  paperId,
  annotationId,
  visibility,
  authorId,
  currentUserId,
  workspaceActive,
  onShared
}: {
  workspaceId: string;
  paperId: string;
  annotationId: string;
  visibility: VisibilityValue;
  authorId: string;
  currentUserId: string;
  workspaceActive: boolean;
  onShared?: (annotationId: string) => void;
}) {
  const t = useTranslations("share");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  if (
    !canShareAnnotation(
      { visibility, author: { id: authorId } },
      currentUserId,
      workspaceActive
    )
  ) {
    return null;
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await shareAnnotation({ workspaceId, paperId, annotationId });
      setDone(true);
      toast.success(t("success"));
      onShared?.(annotationId);
    } catch {
      // The row stays PERSONAL; keep the control available for a retry.
      setFailed(true);
      toast.error(t("failure"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        aria-label={t("action")}
        data-testid="share-annotation"
        disabled={busy || done}
        onClick={(event) => {
          // The annotation card itself is clickable; sharing must not also select it.
          event.stopPropagation();
          void submit();
        }}
        className="rounded border border-accent/40 px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent/5 disabled:opacity-60"
      >
        {busy ? t("sharing") : t("action")}
      </button>
      {done ? (
        <span role="status" className="text-[10px] text-success">
          {t("successShort")}
        </span>
      ) : null}
      {failed ? (
        <span role="alert" className="text-[10px] text-danger">
          {t("failureShort")}
        </span>
      ) : null}
    </span>
  );
}
