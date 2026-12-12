"use client";

import { useTranslations } from "next-intl";

export type AgentActivityItem = {
  id: string;
  label: string;
  status: string;
  latencyMs?: number | null;
};

const STATUS_KEYS: Record<string, string> = {
  RUNNING: "activityStatusRunning",
  SUCCEEDED: "activityStatusSucceeded",
  FAILED: "activityStatusFailed",
  PENDING: "activityStatusPending",
  CANCELLED: "activityStatusCancelled"
};

const STATUS_STYLE: Record<string, string> = {
  RUNNING: "bg-blue-100 text-blue-700",
  SUCCEEDED: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-red-100 text-red-700",
  CANCELLED: "bg-muted/20 text-muted",
  PENDING: "bg-muted/10 text-muted"
};

export function AgentActivityTimeline({ items }: { items: AgentActivityItem[] }) {
  const t = useTranslations("agent");
  return (
    <section className="rounded-lg border border-border bg-surface p-3" data-testid="agent-activity">
      <h2 className="mb-2 text-sm font-semibold">{t("activityTitle")}</h2>
      {items.length === 0 ? (
        <p className="text-xs text-muted">{t("activityEmpty")}</p>
      ) : (
        <ol className="space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 text-xs"
              data-testid="agent-activity-item"
            >
              <span
                className={`rounded px-1.5 py-0.5 font-medium ${
                  STATUS_STYLE[item.status] ?? "bg-muted/10 text-muted"
                }`}
                dir="auto"
              >
                {t(STATUS_KEYS[item.status] ?? "activityStatusPending")}
              </span>
              <span dir="auto">{item.label}</span>
              {typeof item.latencyMs === "number" ? (
                <span className="text-muted" dir="ltr">{Math.round(item.latencyMs)} ms</span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
