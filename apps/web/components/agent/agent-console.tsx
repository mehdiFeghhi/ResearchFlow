"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type Conversation = {
  id: string;
  title: string | null;
  hermesSessionId: string;
  createdAt: string;
};

type Message = {
  id: string;
  role: string;
  status: string;
  content: string;
  seq: number;
  createdAt: string;
  runId: string | null;
};

type Run = {
  id: string;
  status: string;
  hermesRunId: string | null;
  errorCode: string | null;
  createdAt: string;
};

type ConversationDetail = {
  conversation: Conversation;
  messages: Message[];
  runs: Run[];
};

function eventData(event: Event): Record<string, unknown> {
  try {
    return JSON.parse((event as MessageEvent).data) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function AgentConsole({ workspaceId, enabled }: { workspaceId: string; enabled: boolean }) {
  const t = useTranslations("agent");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState("");
  const [streamingRunId, setStreamingRunId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const sourceRef = useRef<EventSource | null>(null);
  const completedRunsRef = useRef<Set<string>>(new Set());

  const closeStream = useCallback(() => {
    sourceRef.current?.close();
    sourceRef.current = null;
  }, []);

  const loadDetail = useCallback(
    async (conversationId: string) => {
      const response = await fetch(`/api/w/${workspaceId}/agent/conversations/${conversationId}`, {
        cache: "no-store"
      });
      if (!response.ok) throw new Error("load failed");
      const data = (await response.json()) as ConversationDetail;
      setDetail(data);
      return data;
    },
    [workspaceId]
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
    setActiveId(data.conversation.id);
    await loadDetail(data.conversation.id);
    return data.conversation;
  }, [loadDetail, workspaceId]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/w/${workspaceId}/agent/conversations`, { cache: "no-store" });
        if (!response.ok) throw new Error("load failed");
        const data = (await response.json()) as { conversations: Conversation[] };
        if (cancelled) return;
        setConversations(data.conversations);
        const first = data.conversations[0];
        if (first) {
          setActiveId(first.id);
          await loadDetail(first.id);
        } else {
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
  }, [closeStream, createConversation, enabled, loadDetail, t, workspaceId]);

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
      if (activeId) {
        void loadDetail(activeId).catch(() => undefined);
        // The worker persists the assistant message just after the bridge
        // writes the terminal event; refetch once more so the UI cannot get
        // stuck on a pre-persistence snapshot.
        window.setTimeout(() => {
          void loadDetail(activeId).catch(() => undefined);
        }, 1_000);
      }
    },
    [activeId, closeStream, loadDetail]
  );

  const subscribe = useCallback(
    (runId: string) => {
      closeStream();
      setStreamingRunId(runId);
      setStreamingText("");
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
    [closeStream, finishRun, workspaceId]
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
    if (!content || busy || !activeId) return;
    setBusy(true);
    setError(null);
    setStreamingText("");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/agent/conversations/${activeId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content })
        }
      );
      if (!response.ok) throw new Error("send failed");
      const data = (await response.json()) as { run: Run };
      setInput("");
      await loadDetail(activeId);
      subscribe(data.run.id);
    } catch {
      setBusy(false);
      setError(t("actionFailed"));
    }
  }, [activeId, busy, input, loadDetail, subscribe, t, workspaceId]);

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
      <div className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
        {t("disabled")}
      </div>
    );
  }

  const messages = detail?.messages ?? [];
  const showStreaming = streamingRunId !== null;

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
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
                    setActiveId(conversation.id);
                    void loadDetail(conversation.id).catch(() => setError(t("loadFailed")));
                  }}
                  className={`w-full truncate rounded-md px-2 py-1.5 text-left text-sm ${
                    conversation.id === activeId ? "bg-accent/10 font-medium" : "hover:bg-muted/10"
                  }`}
                >
                  {conversation.title ?? t("newConversation")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="flex min-h-[480px] flex-col rounded-lg border border-border bg-surface">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.length === 0 && !showStreaming ? (
            <p className="text-sm text-muted">{t("emptyConversation")}</p>
          ) : null}
          {messages.map((message) => (
            <article key={message.id} className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                {message.role === "USER" ? t("you") : t("assistant")}
              </p>
              <div className="whitespace-pre-wrap text-sm">{message.content}</div>
            </article>
          ))}
          {showStreaming ? (
            <article className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("assistant")}</p>
              <div className="whitespace-pre-wrap text-sm">
                {streamingText || <span className="text-muted">{t("sending")}</span>}
              </div>
            </article>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
        </div>

        <div className="space-y-2 border-t border-border p-3">
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>
              {t("status")}: {activeRun?.status ?? (detail?.runs[0]?.status ?? "—")}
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
              className="min-h-[44px] flex-1 resize-y rounded-md border border-border bg-background px-3 py-2 text-sm"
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

      <section className="rounded-lg border border-border bg-surface p-3 lg:col-span-2">
        <h2 className="mb-2 text-sm font-semibold">{t("runHistory")}</h2>
        {detail?.runs.length ? (
          <ul className="space-y-1 text-xs">
            {detail.runs.map((run) => (
              <li key={run.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{run.id.slice(0, 10)}</span>
                <span className="rounded bg-muted/10 px-1.5 py-0.5">{run.status}</span>
                {run.errorCode ? <span className="text-red-600">{run.errorCode}</span> : null}
                <span className="text-muted">{new Date(run.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">{t("noRuns")}</p>
        )}
      </section>
    </div>
  );
}
