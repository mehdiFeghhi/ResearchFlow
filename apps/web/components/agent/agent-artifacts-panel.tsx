"use client";

import { useLocale, useTranslations } from "next-intl";

export type AgentArtifactItem = {
  id: string;
  runId: string;
  kind: string;
  status: string;
  canonicalType: string | null;
  canonicalId: string | null;
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
  link: string | null;
};

const KIND_KEYS: Record<string, string> = {
  research_note: "artifactNote",
  research_note_update: "artifactNote",
  research_report: "artifactReport",
  research_report_update: "artifactReport",
  research_finding: "artifactFinding",
  research_finding_update: "artifactFinding",
  research_task: "artifactTask",
  research_task_update: "artifactTask",
  research_task_status: "artifactTask",
  task_progress_note: "artifactProgressNote",
  agent_work_time: "artifactWorkTime"
};

export function AgentArtifactsPanel({ artifacts }: { artifacts: AgentArtifactItem[] }) {
  const t = useTranslations("agent");
  const locale = useLocale();
  const dateLocale = locale === "fa" ? "fa-IR" : locale === "zh" ? "zh-CN" : "en-US";

  return (
    <section
      className="rounded-lg border border-border bg-surface p-3"
      data-testid="agent-artifacts"
    >
      <h2 className="mb-2 text-sm font-semibold">{t("artifactsTitle")}</h2>
      {artifacts.length === 0 ? (
        <p className="text-xs text-muted">{t("artifactsEmpty")}</p>
      ) : (
        <ul className="space-y-1.5 text-xs">
          {artifacts.map((artifact) => {
            const label = KIND_KEYS[artifact.kind] ? t(KIND_KEYS[artifact.kind]!) : artifact.kind;
            const content = (
              <>
                <span className="rounded bg-muted/10 px-1.5 py-0.5" dir="ltr">
                  {artifact.status}
                </span>
                <span dir="auto">{label}</span>
                <span className="text-muted" dir="ltr">
                  {new Date(artifact.updatedAt).toLocaleString(dateLocale)}
                </span>
                {artifact.errorCode ? (
                  <span className="text-red-600" dir="ltr">
                    {artifact.errorCode}
                  </span>
                ) : null}
              </>
            );
            return (
              <li key={artifact.id} className="flex flex-wrap items-center gap-2">
                {artifact.link ? (
                  <a className="inline-flex flex-wrap items-center gap-2 underline" href={artifact.link}>
                    {content}
                  </a>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-muted" dir="auto">
        {t("artifactsHint")}
      </p>
    </section>
  );
}
