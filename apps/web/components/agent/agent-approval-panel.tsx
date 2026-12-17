"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

export type AgentApprovalItem = {
  id: string;
  status: string;
  tool: string;
  target: { type: string; id: string | null; label: string };
  consequences: string[];
  args: Record<string, unknown>;
  payloadHash: string;
  runId: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  artifact: {
    id: string;
    status: string;
    canonicalType: string | null;
    canonicalId: string | null;
    errorCode: string | null;
  } | null;
};

export function AgentApprovalPanel({
  workspaceId,
  approvals,
  onDecided
}: {
  workspaceId: string;
  approvals: AgentApprovalItem[];
  onDecided: () => void;
}) {
  const t = useTranslations("agent");
  const locale = useLocale();
  const dateLocale = locale === "fa" ? "fa-IR" : locale === "zh" ? "zh-CN" : "en-US";
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (approval: AgentApprovalItem, decision: "APPROVE" | "REJECT") => {
    setBusyId(approval.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/agent/approvals/${encodeURIComponent(approval.id)}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision, payloadHash: approval.payloadHash })
        }
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? "decision failed");
      }
      onDecided();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("actionFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const pending = approvals.filter((approval) => approval.status === "PENDING");
  const decided = approvals.filter((approval) => approval.status !== "PENDING").slice(0, 5);

  return (
    <section
      className="rounded-lg border border-amber-300 bg-amber-50/60 p-3"
      data-testid="agent-approvals"
    >
      <h2 className="mb-2 text-sm font-semibold">{t("approvalTitle")}</h2>
      {pending.length === 0 ? (
        <p className="text-xs text-muted">{t("approvalEmpty")}</p>
      ) : (
        <ul className="space-y-3">
          {pending.map((approval) => (
            <li
              key={approval.id}
              className="space-y-2 rounded-md border border-amber-200 bg-white p-2.5 text-xs"
              data-testid="agent-approval-item"
            >
              <div className="font-medium" dir="auto">
                {t("approvalRequested")}: {approval.tool}
              </div>
              <div className="text-muted" dir="auto">
                {t("approvalTarget")}: <bdi>{approval.target.label}</bdi>
                {approval.target.type ? ` (${approval.target.type})` : ""}
              </div>
              <div>
                <span className="font-medium">{t("approvalChanges")}</span>
                <pre
                  className="mt-1 max-h-40 overflow-auto rounded bg-muted/5 p-2 text-[11px]"
                  dir="ltr"
                >
                  {JSON.stringify(approval.args, null, 2)}
                </pre>
              </div>
              {approval.consequences.length > 0 ? (
                <div>
                  <span className="font-medium">{t("approvalConsequences")}</span>
                  <ul className="mt-1 list-disc space-y-0.5 ps-5" dir="auto">
                    {approval.consequences.map((consequence) => (
                      <li key={consequence}>{consequence}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="text-muted" dir="auto">
                {t("approvalExpires")}: {new Date(approval.expiresAt).toLocaleString(dateLocale)}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId === approval.id}
                  onClick={() => void decide(approval, "APPROVE")}
                  className="rounded-md bg-success px-3 py-1.5 font-medium text-success-contrast disabled:opacity-50"
                >
                  {t("approvalApprove")}
                </button>
                <button
                  type="button"
                  disabled={busyId === approval.id}
                  onClick={() => void decide(approval, "REJECT")}
                  className="rounded-md border border-border px-3 py-1.5 font-medium disabled:opacity-50"
                >
                  {t("approvalReject")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {decided.length > 0 ? (
        <div className="mt-3 space-y-1 border-t border-amber-200 pt-2 text-xs">
          <p className="font-medium">{t("approvalRecent")}</p>
          <ul className="space-y-1">
            {decided.map((approval) => (
              <li key={approval.id} className="flex flex-wrap items-center gap-2" dir="auto">
                <span className="rounded bg-muted/10 px-1.5 py-0.5" dir="ltr">
                  {approval.status}
                </span>
                <span>{approval.target.label}</span>
                {approval.artifact?.errorCode ? (
                  <span className="text-red-600" dir="ltr">
                    {approval.artifact.errorCode}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <p className="mt-2 text-xs text-red-600" dir="auto">
          {error}
        </p>
      ) : null}
      <p className="mt-2 text-[11px] text-muted" dir="auto">
        {t("approvalPolicy")}
      </p>
    </section>
  );
}
