"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  TASK_DELIVERABLE_KINDS,
  type TaskDeliverableKindValue
} from "@paper-viewer/core/research-tasks";
import type {
  DeliverableAnchorOptions,
  ResearchTaskItem
} from "@/lib/research-task-ui";

/**
 * P4-T04 — one submission form per task. The server validates the typed anchor
 * again; this component only builds the approved shape.
 */
export function ResearchTaskDeliverableForm({
  workspaceId,
  taskId,
  anchors,
  onTaskUpdated
}: {
  workspaceId: string;
  taskId: string;
  anchors: DeliverableAnchorOptions;
  onTaskUpdated: (task: ResearchTaskItem) => void;
}) {
  const t = useTranslations("researchTasks");
  const tKind = useTranslations("deliverableKind");
  const [kind, setKind] = useState<TaskDeliverableKindValue>("TEXT");
  const [paperId, setPaperId] = useState("");
  const [annotationKey, setAnnotationKey] = useState("");
  const [topicId, setTopicId] = useState("");
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const draftTaskIdRef = useRef(taskId);
  const currentTaskIdRef = useRef(taskId);
  const operationIdRef = useRef(0);
  currentTaskIdRef.current = taskId;

  function resetAnchor() {
    setPaperId("");
    setAnnotationKey("");
    setTopicId("");
    setText("");
  }

  // The draft belongs to the task it started on. A selection change aborts
  // pending work and clears the form instead of retargeting it.
  useLayoutEffect(() => {
    if (draftTaskIdRef.current === taskId) return;
    draftTaskIdRef.current = taskId;
    operationIdRef.current += 1;
    resetAnchor();
    setKind("TEXT");
    setSubmitting(false);
    setError(null);
    setSubmitted(false);
  }, [taskId]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const targetTaskId = draftTaskIdRef.current;
    if (targetTaskId !== currentTaskIdRef.current) {
      resetAnchor();
      setError(null);
      setSubmitted(false);
      return;
    }
    const operationId = ++operationIdRef.current;
    setSubmitting(true);
    setError(null);
    setSubmitted(false);

    const body: Record<string, string> = { kind };
    if (kind === "PAPER") {
      if (!paperId) {
        setError(t("invalidAnchor"));
        setSubmitting(false);
        return;
      }
      body.paperId = paperId;
    } else if (kind === "ANNOTATION") {
      const [selectedPaperId, annotationId] = annotationKey.split("::");
      if (!selectedPaperId || !annotationId) {
        setError(t("invalidAnchor"));
        setSubmitting(false);
        return;
      }
      body.paperId = selectedPaperId;
      body.annotationId = annotationId;
    } else if (kind === "TOPIC") {
      if (!topicId) {
        setError(t("invalidAnchor"));
        setSubmitting(false);
        return;
      }
      body.topicId = topicId;
    } else {
      if (text.trim() === "") {
        setError(t("invalidAnchor"));
        setSubmitting(false);
        return;
      }
      body.text = text;
    }

    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/research-tasks/${encodeURIComponent(targetTaskId)}/deliverables`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        }
      );
      if (operationId !== operationIdRef.current) return;
      const data = (await response.json().catch(() => ({}))) as {
        task?: ResearchTaskItem;
        code?: string;
      };
      if (!response.ok) {
        if (data.code === "DELIVERABLE_ANCHOR_NOT_FOUND") setError(t("anchorNotFound"));
        else if (data.code === "DELIVERABLE_INVALID_ANCHOR") setError(t("invalidAnchor"));
        else setError(t("deliverableSubmitError"));
        return;
      }
      if (!data.task) throw new Error("deliverable response missing task");
      if (targetTaskId !== currentTaskIdRef.current) return;
      onTaskUpdated(data.task);
      resetAnchor();
      setSubmitted(true);
    } catch {
      if (operationId === operationIdRef.current) setError(t("deliverableSubmitError"));
    } finally {
      if (operationId === operationIdRef.current) setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} data-testid="deliverable-form" className="mt-2 space-y-2">
      <p className="text-[10px] text-muted">{t("draftSwitchNote")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
          {t("deliverableKind")}
          <select
            aria-label={t("deliverableKind")}
            value={kind}
            disabled={submitting}
            onChange={(event) => {
              setKind(event.target.value as TaskDeliverableKindValue);
              resetAnchor();
              setError(null);
              setSubmitted(false);
            }}
            className="rounded border border-control px-1.5 py-1 text-[11px] text-ink"
          >
            {TASK_DELIVERABLE_KINDS.map((value) => (
              <option key={value} value={value}>
                {tKind(value)}
              </option>
            ))}
          </select>
        </label>

        {kind === "PAPER" ? (
          <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            {t("deliverablePaper")}
            <select
              aria-label={t("deliverablePaper")}
              value={paperId}
              disabled={submitting}
              onChange={(event) => setPaperId(event.target.value)}
              className="max-w-56 rounded border border-control px-1.5 py-1 text-[11px] text-ink"
            >
              <option value="">{t("noAnchorOptions")}</option>
              {anchors.papers.map((paper) => (
                <option key={paper.id} value={paper.id}>
                  {paper.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {kind === "ANNOTATION" ? (
          <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            {t("deliverableAnnotation")}
            <select
              aria-label={t("deliverableAnnotation")}
              value={annotationKey}
              disabled={submitting}
              onChange={(event) => setAnnotationKey(event.target.value)}
              className="max-w-72 rounded border border-control px-1.5 py-1 text-[11px] text-ink"
            >
              <option value="">{t("noAnchorOptions")}</option>
              {anchors.annotations.map((annotation) => (
                <option
                  key={`${annotation.paperId}::${annotation.id}`}
                  value={`${annotation.paperId}::${annotation.id}`}
                >
                  {annotation.paperTitle}
                  {annotation.quotedText ? ` — ${annotation.quotedText.slice(0, 60)}` : ""}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {kind === "TOPIC" ? (
          <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
            {t("deliverableTopic")}
            <select
              aria-label={t("deliverableTopic")}
              value={topicId}
              disabled={submitting}
              onChange={(event) => setTopicId(event.target.value)}
              className="max-w-56 rounded border border-control px-1.5 py-1 text-[11px] text-ink"
            >
              <option value="">{t("noAnchorOptions")}</option>
              {anchors.topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {kind === "TEXT" ? (
          <label className="block w-full text-[11px] text-muted">
            {t("deliverableText")}
            <textarea
              aria-label={t("deliverableText")}
              rows={2}
              maxLength={20_000}
              value={text}
              disabled={submitting}
              onChange={(event) => setText(event.target.value)}
              className="mt-1 w-full rounded border border-control px-2 py-1 text-[11px] text-ink"
            />
          </label>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="rounded border border-control bg-white px-2 py-1 text-[11px] text-ink transition-colors hover:bg-surface disabled:opacity-60"
        >
          {submitting ? t("submittingDeliverable") : t("submitDeliverable")}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[11px] text-danger">
          {error}
        </p>
      ) : null}
      {submitted ? (
        <p role="status" className="text-[11px] text-success">
          {t("deliverableSubmitted")}
        </p>
      ) : null}
    </form>
  );
}
