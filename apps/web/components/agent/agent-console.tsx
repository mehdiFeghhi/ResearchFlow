"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AgentActivityTimeline, type AgentActivityItem } from "./agent-activity-timeline";
import { AgentResearchMessage, type AgentMessageView } from "./agent-research-message";
import { AgentApprovalPanel, type AgentApprovalItem } from "./agent-approval-panel";
import { AgentArtifactsPanel, type AgentArtifactItem } from "./agent-artifacts-panel";
import { InspectButton } from "@/components/shell/inspector";

type Conversation = {
  id: string;
  title: string | null;
  hermesSessionId: string;
  createdAt: string;
};

type Message = AgentMessageView;

type Run = {
  id: string;
  status: string;
  hermesRunId: string | null;
  errorCode: string | null;
  errorMessage?: string | null;
  createdAt: string;
  finishedAt?: string | null;
};

type ConversationDetail = {
  conversation: Conversation;
  messages: Message[];
  runs: Run[];
};

type RunActivityResponse = {
  run: Run;
  steps: Array<{
    id: string;
    seq: number;
    kind: string;
    status: string;
    title: string | null;
    latencyMs: number | null;
  }>;
  toolCalls: Array<{
    id: string;
    toolName: string;
    status: string;
    authorization: string | null;
    latencyMs: number | null;
    errorCode: string | null;
  }>;
};

const TOOL_LABEL_KEYS: Record<string, string> = {
  search_papers: "toolSearchPapers",
  get_paper: "toolGetPaper",
  search_evidence: "toolSearchEvidence",
  read_evidence: "toolReadEvidence",
  list_topics: "toolListTopics",
  get_topic: "toolGetTopic",
  list_projects: "toolListProjects",
  get_project_context: "toolGetProjectContext",
  list_research_tasks: "toolListResearchTasks",
  get_task_context: "toolGetTaskContext",
  list_library: "toolListLibrary",
  get_run_context: "toolGetRunContext",
  list_allowed_tools: "toolListAllowedTools",
  create_note: "toolCreateNote",
  update_note: "toolUpdateNote",
  create_finding: "toolCreateFinding",
  update_finding: "toolUpdateFinding",
  create_report_draft: "toolCreateReport",
  update_report_draft: "toolUpdateReport",
  add_task_progress_note: "toolTaskProgressNote",
  update_task: "toolUpdateTask",
  update_task_status: "toolUpdateTaskStatus",
  create_task: "toolCreateTask",
  record_task_work: "toolRecordTaskWork",
  propose_report_publication: "toolProposeReportPublication",
  propose_finding_publication: "toolProposeFindingPublication",
  propose_task_assignment: "toolProposeTaskAssignment",
  propose_task_completion: "toolProposeTaskCompletion",
  external_search: "toolExternalSearch",
  external_fetch: "toolExternalFetch",
  list_websites: "toolListWebsites",
  read_website: "toolReadWebsite",
  search_website: "toolSearchWebsite",
  compare_website_versions: "toolCompareWebsiteVersions",
  refresh_website_snapshot: "toolRefreshWebsite",
  annotate_website: "toolAnnotateWebsite"
};

function eventData(event: Event): Record<string, unknown> {
  try {
    return JSON.parse((event as MessageEvent).data) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function toolSegment(name: string): string {
  const parts = name.split(".");
  return parts[parts.length - 1] ?? name;
}

export function AgentConsole({ workspaceId, enabled }: { workspaceId: string; enabled: boolean }) {
  const t = useTranslations("agent");
  const locale = useLocale();
  const dateLocale = locale === "fa" ? "fa-IR" : locale === "zh" ? "zh-CN" : "en-US";
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState("");
  const [streamingRunId, setStreamingRunId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [activity, setActivity] = useState<AgentActivityItem[]>([]);
  const [approvals, setApprovals] = useState<AgentApprovalItem[]>([]);
  const [artifacts, setArtifacts] = useState<AgentArtifactItem[]>([]);
  const sourceRef = useRef<EventSource | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const completedRunsRef = useRef<Set<string>>(new Set());

  const toolLabel = useCallback(
    (name: string): string => {
      const segment = toolSegment(name);
      const withoutPrefix = name.startsWith("research_") ? name.slice("research_".length) : name;
      const key = TOOL_LABEL_KEYS[segment] ?? TOOL_LABEL_KEYS[withoutPrefix];
      return key ? t(key) : name;
    },
    [t]
  );

  const selectConversation = useCallback((conversationId: string | null) => {
    // Keep a synchronous reference so an immediate Send after "New
    // conversation" cannot target the previously active conversation while
    // React state is still settling.
    activeIdRef.current = conversationId;
    setActiveId(conversationId);
  }, []);

  const closeStream = useCallback(() => {
    sourceRef.current?.close();
    sourceRef.current = null;
  }, []);

  const loadActivity = useCallback(
    async (runId: string) => {
      try {
        const response = await fetch(`/api/w/${workspaceId}/agent/runs/${runId}`, {
          cache: "no-store"
        });
        if (!response.ok) return;
        const data = (await response.json()) as RunActivityResponse;
        const items: AgentActivityItem[] =
          data.steps.length > 0
            ? data.steps.map((step) => ({
                id: step.id,
                label:
                  step.kind === "TOOL" && step.title
                    ? toolLabel(step.title)
                    : step.kind === "MODEL"
                      ? t("assistant")
                      : step.kind,
                status: step.status,
                latencyMs: step.latencyMs
              }))
            : data.toolCalls.map((call) => ({
                id: call.id,
                label: toolLabel(call.toolName),
                status: call.status === "ALLOWED" || call.status === "RUNNING" ? "RUNNING" : call.status,
                latencyMs: call.latencyMs
              }));
        setActivity(items);
      } catch {
        // Activity is an inspection surface; a failed fetch must not break chat.
      }
    },
    [t, toolLabel, workspaceId]
  );

  const loadApprovals = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/agent/approvals`,
        { cache: "no-store" }
      );
      if (!response.ok) return;
      const data = (await response.json()) as { approvals: AgentApprovalItem[] };
      setApprovals(data.approvals);
    } catch {
      // Approvals are an inspection surface; a failed fetch must not break chat.
    }
  }, [workspaceId]);

  const loadArtifacts = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/agent/artifacts?limit=20`,
        { cache: "no-store" }
      );
      if (!response.ok) return;
      const data = (await response.json()) as { artifacts: AgentArtifactItem[] };
      setArtifacts(data.artifacts);
    } catch {
      // Artifacts are an inspection surface; a failed fetch must not break chat.
    }
  }, [workspaceId]);

  const loadDetail = useCallback(    async (conversationId: string) => {
      const response = await fetch(`/api/w/${workspaceId}/agent/conversations/${conversationId}`, {
        cache: "no-store"
      });
      if (!response.ok) throw new Error("load failed");
      const data = (await response.json()) as ConversationDetail;
      setDetail(data);
      const latest = data.runs[0];
      if (latest) void loadActivity(latest.id);
      return data;
    },
    [loadActivity, workspaceId]
  );

  const createConversation = useCallback(async () => {
    const response = await fetch(`/api/w/${workspaceId}/agent/conversations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    if (!response.ok) throw new Error("create failed");
    const data = (await response.json()) as { conversation: Conversation };
    setConversations((current) => [data.conversation, ...current]);
    selectConversation(data.conversation.id);
    setActivity([]);
    await loadDetail(data.conversation.id);
    return data.conversation;
  }, [loadDetail, selectConversation, workspaceId]);

  useEffect(() => {
    if (!enabled) return;
    void loadApprovals();
    void loadArtifacts();
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/w/${workspaceId}/agent/conversations`, { cache: "no-store" });
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as { conversations: Conversation[] };
        if (cancelled) return;
        setConversations(data.conversations);
        const first = data.conversations[0];
        // Only auto-select when nothing is active. Re-running this effect after
        // "New conversation" must not switch back to the first conversation and
        // make the next Send target the wrong conversation.
        if (first && !activeIdRef.current) {
          selectConversation(first.id);
          await loadDetail(first.id);
        } else if (!first && !activeIdRef.current) {
          await createConversation();
        }
      } catch {
        if (!cancelled) setError(t("loadFailed"));
      }
    })();
    return () => {
      cancelled = true;
      closeStream();
    };
    // Intentionally once per Workspace: depending on callback identities makes
    // the effect re-run after a new conversation is created and re-select the
    // first conversation (a real race observed in the browser E2E).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, workspaceId]);

  const activeRun = useMemo(() => {
    const runs = detail?.runs ?? [];
    return (
      runs.find(
        (run) =>
          ["QUEUED", "RUNNING", "CANCELLING", "WAITING_APPROVAL"].includes(run.status) &&
          !completedRunsRef.current.has(run.id)
      ) ?? null
    );
  }, [detail, streamingRunId]);

  const finishRun = useCallback(
    (runId: string) => {
      completedRunsRef.current.add(runId);
      closeStream();
      setStreamingRunId(null);
      setBusy(false);
      setCancelling(false);
      void loadApprovals();
      void loadArtifacts();
      const conversationId = activeIdRef.current;
      if (conversationId) {
        void loadDetail(conversationId).catch(() => undefined);
        // The worker persists the assistant message just after the bridge
        // writes the terminal event; refetch once more so the UI cannot get
        // stuck on a pre-persistence snapshot.
        window.setTimeout(() => {
          void loadDetail(conversationId).catch(() => undefined);
        }, 1_000);
      }
    },
    [closeStream, loadApprovals, loadArtifacts, loadDetail]
  );

  const subscribe = useCallback(
    (runId: string) => {
      closeStream();
      setStreamingRunId(runId);
      setStreamingText("");
      setActivity([]);
      const source = new EventSource(`/api/w/${workspaceId}/agent/runs/${runId}/events`);
      sourceRef.current = source;
      const on = (type: string, handler: (data: Record<string, unknown>) => void) => {
        source.addEventListener(type, (event) => handler(eventData(event)));
      };
      on("message.delta", (data) => {
        const payload = (data.payload ?? {}) as Record<string, unknown>;
        const delta = typeof payload.delta === "string" ? payload.delta : "";
        if (delta) setStreamingText((current) => current + delta);
      });
      on("tool.started", (data) => {
        const payload = (data.payload ?? {}) as Record<string, unknown>;
        const name = typeof payload.tool === "string" ? payload.tool : "tool";
        const key =
          typeof payload.tool_call_id === "string" && payload.tool_call_id.length > 0
            ? payload.tool_call_id
            : `seq-${String(data.seq ?? Date.now())}`;
        setActivity((current) => [
          ...current,
          { id: key, label: toolLabel(name), status: "RUNNING" }
        ]);
      });
      on("tool.completed", (data) => {
        const payload = (data.payload ?? {}) as Record<string, unknown>;
        const name = typeof payload.tool === "string" ? payload.tool : "tool";
        const key =
          typeof payload.tool_call_id === "string" && payload.tool_call_id.length > 0
            ? payload.tool_call_id
            : null;
        const failed = payload.error === true;
        const duration = typeof payload.duration === "number" ? Math.round(payload.duration * 1000) : null;
        setActivity((current) => {
          const index = key ? current.findIndex((item) => item.id === key) : -1;
          if (index >= 0) {
            const next = [...current];
            next[index] = {
              ...next[index]!,
              status: failed ? "FAILED" : "SUCCEEDED",
              latencyMs: duration
            };
            return next;
          }
          return [
            ...current,
            {
              id: key ?? `done-${Date.now()}`,
              label: toolLabel(name),
              status: failed ? "FAILED" : "SUCCEEDED",
              latencyMs: duration
            }
          ];
        });
      });
      on("approval.requested", () => {
        void loadApprovals();
      });
      on("approval.executed", () => {
        void loadApprovals();
        void loadArtifacts();
      });
      on("approval.rejected", () => {
        void loadApprovals();
      });
      on("approval.expired", () => {
        void loadApprovals();
      });
      on("approval.cancelled", () => {
        void loadApprovals();
      });
      on("approval.failed", () => {
        void loadApprovals();
        void loadArtifacts();
      });
      on("run.completed", (data) => {
        const payload = (data.payload ?? {}) as Record<string, unknown>;
        if (typeof payload.output === "string" && payload.output.length > 0) {
          setStreamingText(payload.output);
        }
        // Fallback for a dropped `done` frame. Only the stream that is still
        // current may finish; a delayed callback from a previous run must not
        // close a newer run's subscription.
        window.setTimeout(() => {
          if (sourceRef.current === source) finishRun(runId);
        }, 500);
      });
      const finish = () => {
        if (sourceRef.current === source) finishRun(runId);
      };
      on("done", finish);
      on("timeout", finish);
      on("error", finish);
      on("run.failed", finish);
      on("run.cancelled", finish);
      on("run.interrupted", finish);
      source.onerror = () => {
        // EventSource retries automatically; close only if the run is terminal
        // in the canonical view, otherwise let it reconnect.
      };
    },
    [closeStream, finishRun, loadApprovals, loadArtifacts, toolLabel, workspaceId]
  );

  // Resume the canonical event stream after a refresh or a navigation back to
  // an active run. The server replays from sequence 0 and the bridge/DB remain
  // authoritative, so the client never invents missing deltas.
  useEffect(() => {
    if (!enabled || !activeRun || !activeId) return;
    if (streamingRunId === activeRun.id) return;
    if (completedRunsRef.current.has(activeRun.id)) return;
    subscribe(activeRun.id);
  }, [activeId, activeRun, enabled, streamingRunId, subscribe]);

  const send = useCallback(async () => {
    const content = input.trim();
    const conversationId = activeIdRef.current;
    if (!content || busy || !conversationId) return;
    setBusy(true);
    setError(null);
    setStreamingText("");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/agent/conversations/${conversationId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content })
        }
      );
      if (!response.ok) throw new Error("send failed");
      const data = (await response.json()) as { run: Run };
      setInput("");
      await loadDetail(conversationId);
      subscribe(data.run.id);
    } catch {
      setBusy(false);
      setError(t("actionFailed"));
    }
  }, [busy, input, loadDetail, subscribe, t, workspaceId]);

  const cancel = useCallback(async () => {
    if (!activeRun) return;
    setCancelling(true);
    try {
      const response = await fetch(`/api/w/${workspaceId}/agent/runs/${activeRun.id}/cancel`, {
        method: "POST"
      });
      if (!response.ok) throw new Error("cancel failed");
      if (detail) await loadDetail(detail.conversation.id);
    } catch {
      setError(t("actionFailed"));
    } finally {
      setCancelling(false);
    }
  }, [activeRun, detail, loadDetail, t, workspaceId]);

  if (!enabled) {
    return (
      <div
        className="space-y-3 rounded-lg border border-border bg-surface/60 p-5 text-start"
        data-testid="agent-disabled"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border/70 bg-raised text-muted"
          >
            ✦
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">{t("disabled")}</p>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
              {t("disabledHint")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <a
            className="rounded-md border border-border/70 px-2.5 py-1.5 text-muted hover:border-accent/40 hover:text-accent"
            href={`/settings/agent`}
          >
            {t("disabledConfigure")}
          </a>
          <a
            className="rounded-md border border-border/70 px-2.5 py-1.5 text-muted hover:border-accent/40 hover:text-accent"
            href={`/w/${workspaceId}/work/tasks`}
          >
            {t("disabledBrowseTasks")}
          </a>
        </div>
      </div>
    );
  }

  const messages = detail?.messages ?? [];
  const showStreaming = streamingRunId !== null;

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)_280px]">
      <aside className="space-y-2 rounded-lg border border-border bg-surface p-3">
        <button
          type="button"
          onClick={() => void createConversation().catch(() => setError(t("actionFailed")))}
          className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-white"
        >
          {t("newConversation")}
        </button>
        {conversations.length === 0 ? (
          <p className="text-xs text-muted">{t("noConversations")}</p>
        ) : (
          <ul className="space-y-1">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <button
                  type="button"
                  onClick={() => {
                    selectConversation(conversation.id);
                    setActivity([]);
                    void loadDetail(conversation.id).catch(() => setError(t("loadFailed")));
                  }}
                  className={`w-full truncate rounded-md px-2 py-1.5 text-start text-sm ${
                    conversation.id === activeId ? "bg-accent/10 font-medium" : "hover:bg-muted/10"
                  }`}
                >
                  <bdi>{conversation.title ?? t("newConversation")}</bdi>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section
        className="flex min-h-[480px] flex-col rounded-lg border border-border bg-surface"
        data-active-conversation={activeId ?? ""}
      >
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && !showStreaming ? (
            <p className="text-start text-sm text-muted">{t("emptyConversation")}</p>
          ) : null}
          {messages.map((message) =>
            message.role === "USER" ? (
              <article key={message.id} className="space-y-1">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("you")}</p>
                <div className="whitespace-pre-wrap text-start text-sm" dir="auto">{message.content}</div>
              </article>
            ) : (
              <AgentResearchMessage key={message.id} message={message} />
            )
          )}
          {showStreaming ? (
            <article className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("assistant")}</p>
              <div className="whitespace-pre-wrap text-start text-sm" dir="auto">
                {streamingText || <span className="text-muted">{t("sending")}</span>}
              </div>
            </article>
          ) : null}
          {error ? <p className="text-start text-sm text-red-600" dir="auto">{error}</p> : null}
        </div>

        <div className="space-y-2 border-t border-border p-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>
              {t("status")}: <bdi>{activeRun?.status ?? (detail?.runs[0]?.status ?? "—")}</bdi>
            </span>
            {activeRun ? (
              <button
                type="button"
                onClick={() => void cancel()}
                disabled={cancelling}
                className="rounded-md border border-border px-2 py-1 text-xs disabled:opacity-50"
              >
                {cancelling ? t("cancelling") : t("cancel")}
              </button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t("placeholder")}
              rows={2}
              dir="auto"
              className="min-h-[44px] flex-1 resize-y rounded-md border border-border bg-background px-3 py-2 text-start text-sm"
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || !activeId || input.trim().length === 0}
              className="self-end rounded-md bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? t("sending") : t("send")}
            </button>
          </div>
        </div>
      </section>

      <div className="space-y-4">
        <AgentApprovalPanel
          workspaceId={workspaceId}
          approvals={approvals}
          onDecided={() => {
            void loadApprovals();
            void loadArtifacts();
            const conversationId = activeIdRef.current;
            if (conversationId) void loadDetail(conversationId).catch(() => undefined);
          }}
        />
        <AgentActivityTimeline items={activity} />
        <section className="rounded-lg border border-border bg-surface p-3">
          <h2 className="mb-2 text-sm font-semibold">{t("runHistory")}</h2>
          {detail?.runs.length ? (
            <ul className="space-y-1 text-xs">
              {detail.runs.map((run) => (
                <li key={run.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-mono" dir="ltr">{run.id.slice(0, 10)}</span>
                  <span className="rounded bg-muted/10 px-1.5 py-0.5" dir="ltr">{run.status}</span>
                  {run.errorCode ? <span className="text-red-600" dir="ltr">{run.errorCode}</span> : null}
                  <span className="text-muted">{new Date(run.createdAt).toLocaleString(dateLocale)}</span>
                  <InspectButton id={run.id} type="AGENT_RUN" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted">{t("noRuns")}</p>
          )}
        </section>
        <AgentArtifactsPanel artifacts={artifacts} />
      </div>
    </div>
  );
}
