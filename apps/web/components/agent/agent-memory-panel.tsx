"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

type MemoryEntry = { text: string; secretDetected: boolean };
type PendingWrite = {
  id: string;
  subsystem: "memory" | "skills";
  action: string;
  summary: string;
  origin: string;
  createdAt: number | null;
  secretDetected: boolean;
};
type Skill = {
  name: string;
  description: string;
  category: string;
  origin: "researchflow-bundled" | "hermes-bundled" | "user";
  status: string;
};
type Overview = {
  enabled: boolean;
  available: boolean;
  reason?: string;
  memory?: { enabled: boolean; entries: MemoryEntry[]; charLimit: number; charCount: number };
  user?: { enabled: boolean; entries: MemoryEntry[]; charLimit: number; charCount: number };
  pending: PendingWrite[];
  skills: Skill[];
};

type PendingDetail = {
  id?: string;
  subsystem?: string;
  summary?: string;
  diff?: string;
  operations?: Array<Record<string, unknown>>;
  secretDetected?: boolean;
};

/**
 * M9-C — personal memory and skill transparency surface.
 *
 * It shows the authenticated user's native Hermes memory, staged writes and
 * installed skills. Approve/reject calls the server route, which replays the
 * native Hermes applier; this component has no filesystem or sandbox access.
 */
export function AgentMemoryPanel({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations("agent");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [detail, setDetail] = useState<PendingDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/w/${workspaceId}/agent/memory`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      setOverview((await response.json()) as Overview);
      setError(null);
    } catch {
      setError(t("memoryLoadFailed"));
    }
  }, [workspaceId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = useCallback(
    async (pending: PendingWrite, decision: "approve" | "reject") => {
      setBusy(pending.id);
      try {
        const response = await fetch(
          `/api/w/${workspaceId}/agent/memory/pending/${pending.subsystem}/${pending.id}`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ decision })
          }
        );
        if (!response.ok) throw new Error(String(response.status));
        setDetail(null);
        await load();
      } catch {
        setError(t("memoryActionFailed"));
      } finally {
        setBusy(null);
      }
    },
    [workspaceId, load, t]
  );

  const review = useCallback(
    async (pending: PendingWrite) => {
      setDetailError(null);
      setDetail({ id: pending.id, subsystem: pending.subsystem, summary: pending.summary });
      try {
        const response = await fetch(
          `/api/w/${workspaceId}/agent/memory/pending/${pending.subsystem}/${pending.id}`,
          { cache: "no-store" }
        );
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { detail: PendingDetail };
        setDetail(body.detail);
      } catch {
        setDetailError(t("memoryDetailFailed"));
      }
    },
    [workspaceId, t]
  );

  const remove = useCallback(
    async (target: "memory" | "user", entry: string) => {
      setBusy(`${target}:${entry.slice(0, 24)}`);
      try {
        const response = await fetch(`/api/w/${workspaceId}/agent/memory/entries`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ target, entry })
        });
        if (!response.ok) throw new Error(String(response.status));
        await load();
      } catch {
        setError(t("memoryActionFailed"));
      } finally {
        setBusy(null);
      }
    },
    [workspaceId, load, t]
  );

  if (!overview) {
    return error ? (
      <section className="rounded-lg border border-border bg-surface p-4 text-sm text-red-600">{error}</section>
    ) : (
      <section className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">{t("memoryLoading")}</section>
    );
  }
  if (!overview.enabled) return null;

  const memory = overview.memory;
  const profile = overview.user;
  const bundled = overview.skills.filter((skill) => skill.origin !== "user");
  const userSkills = overview.skills.filter((skill) => skill.origin === "user");

  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-4" aria-labelledby="agent-memory-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="agent-memory-title" className="text-sm font-semibold">{t("memoryTitle")}</h2>
          <p className="mt-1 max-w-3xl text-xs text-muted">{t("memoryDescription")}</p>
        </div>
        <span className={`rounded px-2 py-1 text-xs ${overview.available ? "bg-accent/10" : "bg-red-500/10 text-red-600"}`}>
          {overview.available ? t("memoryAvailable") : t("memoryUnavailable")}
        </span>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {!overview.available ? (
        <p className="text-sm text-muted" dir="auto">
          {t("memoryUnavailableReason")}: {overview.reason ?? "unknown"}
        </p>
      ) : null}

      {overview.available && memory ? (
        <div className="grid gap-4 md:grid-cols-2">
          <MemoryList
            title={t("memoryAgentMemory")}
            entries={memory.entries}
            charCount={memory.charCount}
            charLimit={memory.charLimit}
            empty={t("memoryEmptyMemory")}
            removeLabel={t("memoryRemove")}
            secretLabel={t("memorySecretBlocked")}
            busy={busy}
            onRemove={(entry) => void remove("memory", entry)}
          />
          <MemoryList
            title={t("memoryProfileMemory")}
            entries={profile?.entries ?? []}
            charCount={profile?.charCount ?? 0}
            charLimit={profile?.charLimit ?? 0}
            empty={t("memoryEmptyProfile")}
            removeLabel={t("memoryRemove")}
            secretLabel={t("memorySecretBlocked")}
            busy={busy}
            onRemove={(entry) => void remove("user", entry)}
          />
        </div>
      ) : null}

      {overview.available ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t("memoryPendingTitle")}</h3>
          {overview.pending.length === 0 ? (
            <p className="text-xs text-muted">{t("memoryPendingEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {overview.pending.map((pending) => (
                <li key={`${pending.subsystem}:${pending.id}`} className="rounded-md border border-border p-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-muted/10 px-1.5 py-0.5">{pending.subsystem}</span>
                    <span className="font-mono" dir="ltr">{pending.id}</span>
                    <span className="text-muted">{pending.origin}</span>
                    {pending.secretDetected ? <span className="text-red-600">{t("memorySecretBlocked")}</span> : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-start" dir="auto">{pending.summary}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void review(pending)}
                      className="rounded border border-border px-2 py-1"
                    >
                      {t("memoryReview")}
                    </button>
                    <button
                      type="button"
                      disabled={busy === pending.id || pending.secretDetected}
                      onClick={() => void decide(pending, "approve")}
                      className="rounded bg-accent px-2 py-1 text-white disabled:opacity-50"
                    >
                      {t("memoryApprove")}
                    </button>
                    <button
                      type="button"
                      disabled={busy === pending.id}
                      onClick={() => void decide(pending, "reject")}
                      className="rounded border border-border px-2 py-1 disabled:opacity-50"
                    >
                      {t("memoryReject")}
                    </button>
                  </div>
                  {detail?.id === pending.id ? (
                    <div className="mt-2 rounded border border-border bg-background p-2">
                      {detailError ? <p className="text-red-600">{detailError}</p> : null}
                      {detail.diff ? (
                        <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-start" dir="ltr">{detail.diff}</pre>
                      ) : detail.operations ? (
                        <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-start" dir="ltr">
                          {JSON.stringify(detail.operations, null, 2)}
                        </pre>
                      ) : (
                        <p className="text-muted">{t("memoryLoading")}</p>
                      )}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">{t("memoryApprovalPolicy")}</p>
        </div>
      ) : null}

      {overview.available ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t("memorySkillsTitle")}</h3>
          <p className="text-xs text-muted">{t("memorySkillsNotice")}</p>
          {overview.skills.length === 0 ? (
            <p className="text-xs text-muted">{t("memorySkillsEmpty")}</p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2">
              <SkillGroup title={t("memoryBundledSkills")} skills={bundled} empty={t("memorySkillsEmpty")} />
              <SkillGroup title={t("memoryUserSkills")} skills={userSkills} empty={t("memoryNoUserSkills")} />
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

function MemoryList(props: {
  title: string;
  entries: MemoryEntry[];
  charCount: number;
  charLimit: number;
  empty: string;
  removeLabel: string;
  secretLabel: string;
  busy: string | null;
  onRemove: (entry: string) => void;
}) {
  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{props.title}</h3>
        <span className="text-xs text-muted" dir="ltr">
          {props.charCount}/{props.charLimit}
        </span>
      </div>
      {props.entries.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{props.empty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {props.entries.map((entry, index) => (
            <li key={`${index}:${entry.text.slice(0, 32)}`} className="rounded border border-border/60 p-2 text-xs">
              <p className="whitespace-pre-wrap text-start" dir="auto">{entry.text}</p>
              <div className="mt-1 flex items-center gap-2">
                {entry.secretDetected ? <span className="text-red-600">{props.secretLabel}</span> : null}
                <button
                  type="button"
                  disabled={props.busy !== null}
                  onClick={() => props.onRemove(entry.text)}
                  className="rounded border border-border px-2 py-0.5 disabled:opacity-50"
                >
                  {props.removeLabel}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SkillGroup({ title, skills, empty }: { title: string; skills: Skill[]; empty: string }) {
  return (
    <div className="rounded-md border border-border p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h4>
      {skills.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {skills.map((skill) => (
            <li key={`${skill.origin}:${skill.name}`} className="text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium" dir="ltr">{skill.name}</span>
                <span className="rounded bg-muted/10 px-1.5 py-0.5">{skill.category}</span>
                <span className="text-muted">{skill.origin}</span>
              </div>
              <p className="text-muted" dir="auto">{skill.description}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
