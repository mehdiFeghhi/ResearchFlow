"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  decideIdleAction,
  resolveRouteContext,
  type ActivityContextTypeValue,
  type ResolvedContext
} from "@paper-viewer/core/activity-tracking";
import { activityFetch, wsPath } from "./activity-client";
import type {
  ActiveActivityDto,
  ActivityPreferenceDto,
  ActivitySessionDto
} from "@/lib/activity/types";

export type StartActivityInput = {
  description?: string | null;
  categoryId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  source?: "TIMER" | "CONTEXT_ASSISTED" | undefined;
  contexts?:
    | Array<{
        contextType: ActivityContextTypeValue;
        contextId: string;
        label?: string | null | undefined;
        source?: "EXPLICIT" | "INFERRED" | undefined;
      }>
    | undefined;
};

type ActivityContextValue = {
  workspaceId: string;
  session: ActivitySessionDto | null;
  serverNow: string;
  preference: ActivityPreferenceDto;
  elapsedSeconds: number;
  loading: boolean;
  error: string | null;
  idlePrompt: boolean;
  idleNotice: string | null;
  contextSuggestion: ResolvedContext | null;
  refresh: () => Promise<void>;
  start: (input: StartActivityInput) => Promise<ActivitySessionDto>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: (idleDetected?: boolean) => Promise<void>;
  update: (input: {
    description?: string | null;
    categoryId?: string | null;
    projectId?: string | null;
    taskId?: string | null;
    contexts?: StartActivityInput["contexts"];
  }) => Promise<void>;
  addContext: (context: ResolvedContext) => Promise<void>;
  switchContext: (context: ResolvedContext) => Promise<void>;
  keepContext: () => Promise<void>;
  dismissIdle: () => void;
  dismissContext: () => void;
};

const ActivityContext = createContext<ActivityContextValue | null>(null);

const DEFAULT_PREFERENCE: ActivityPreferenceDto = {
  idleAction: "ASK",
  idleThresholdSeconds: 900,
  idleGraceSeconds: 60,
  contextAssistEnabled: true,
  autoSwitchContext: false
};

export function ActivityProvider({
  workspaceId,
  children
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<ActivitySessionDto | null>(null);
  const [serverNow, setServerNow] = useState(new Date().toISOString());
  const [preference, setPreference] = useState<ActivityPreferenceDto>(DEFAULT_PREFERENCE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [idlePrompt, setIdlePrompt] = useState(false);
  const [idleNotice, setIdleNotice] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<ResolvedContext | null>(null);
  const dismissedRef = useRef<Set<string>>(new Set());
  const autoAddedRef = useRef<Set<string>>(new Set());
  const lastInteractionRef = useRef(Date.now());
  const idleActionRef = useRef(false);
  const idleAskDismissedRef = useRef(false);

  const apply = useCallback((data: ActiveActivityDto) => {
    setSession(data.session);
    setServerNow(data.serverNow);
    setPreference(data.preference);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await activityFetch<ActiveActivityDto>(wsPath(workspaceId, "/timer"));
      apply(data);
      setError(null);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Could not load the timer.");
    } finally {
      setLoading(false);
    }
  }, [apply, workspaceId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll so a timer started in another tab, or by a server-side change, appears.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  // Live ticker anchored to the server duration, not to a client-start time.
  useEffect(() => {
    if (!session) {
      setElapsedSeconds(0);
      return;
    }
    const base = session.durationSeconds;
    const anchor = Date.now();
    setElapsedSeconds(base);
    if (session.state !== "RUNNING") return;
    const timer = setInterval(() => {
      setElapsedSeconds(base + Math.floor((Date.now() - anchor) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [session?.id, session?.state, session?.durationSeconds, serverNow]);

  const start = useCallback(
    async (input: StartActivityInput) => {
      const created = await activityFetch<ActivitySessionDto>(
        wsPath(workspaceId, "/timer/start"),
        {
          method: "POST",
          body: JSON.stringify({
            ...input,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
          })
        }
      );
      setSession(created);
      setServerNow(new Date().toISOString());
      setError(null);
      await refresh();
      return created;
    },
    [refresh, workspaceId]
  );

  const pause = useCallback(async () => {
    await activityFetch<ActivitySessionDto>(wsPath(workspaceId, "/timer/pause"), {
      method: "POST"
    });
    await refresh();
  }, [refresh, workspaceId]);

  const resume = useCallback(async () => {
    await activityFetch<ActivitySessionDto>(wsPath(workspaceId, "/timer/resume"), {
      method: "POST"
    });
    await refresh();
  }, [refresh, workspaceId]);

  const stop = useCallback(
    async (idleDetected = false) => {
      await activityFetch<ActivitySessionDto>(wsPath(workspaceId, "/timer/stop"), {
        method: "POST",
        body: JSON.stringify({ idleDetected })
      });
      setIdleNotice(null);
      setIdlePrompt(false);
      await refresh();
    },
    [refresh, workspaceId]
  );

  const update = useCallback(
    async (input: Parameters<ActivityContextValue["update"]>[0]) => {
      await activityFetch<ActivitySessionDto>(wsPath(workspaceId, "/timer"), {
        method: "PATCH",
        body: JSON.stringify(input)
      });
      await refresh();
    },
    [refresh, workspaceId]
  );

  const addContext = useCallback(
    async (context: ResolvedContext) => {
      await activityFetch<ActivitySessionDto>(wsPath(workspaceId, "/timer"), {
        method: "PATCH",
        body: JSON.stringify({
          contexts: [
            {
              contextType: context.contextType,
              contextId: context.contextId,
              label: context.label ?? null,
              source: context.source
            }
          ]
        })
      });
      await refresh();
    },
    [refresh, workspaceId]
  );

  const switchContext = useCallback(
    async (context: ResolvedContext) => {
      if (context.contextType === "PROJECT") {
        await update({ projectId: context.contextId, taskId: null });
      } else if (context.contextType === "TASK") {
        await update({ taskId: context.contextId });
      } else {
        await addContext(context);
      }
      setSuggestion(null);
    },
    [addContext, update]
  );

  const keepContext = useCallback(async () => {
    if (
      suggestion &&
      (suggestion.contextType === "PAPER" ||
        suggestion.contextType === "TOPIC" ||
        suggestion.contextType === "LIBRARY_RESOURCE")
    ) {
      await addContext(suggestion);
    }
    setSuggestion(null);
  }, [addContext, suggestion]);

  const dismissIdle = useCallback(() => {
    idleAskDismissedRef.current = true;
    setIdlePrompt(false);
  }, []);
  const dismissContext = useCallback(() => {
    if (suggestion) {
      dismissedRef.current.add(`${suggestion.contextType}:${suggestion.contextId}`);
    }
    setSuggestion(null);
  }, [suggestion]);

  const resolvedContext = useMemo(
    () =>
      resolveRouteContext({
        pathname,
        search: searchParams.toString(),
        workspaceId
      }),
    [pathname, searchParams, workspaceId]
  );

  // Transparent presence heartbeat. Observed time is recorded separately and
  // never added to the session duration.
  useEffect(() => {
    if (!resolvedContext) return;
    let cancelled = false;
    const heartbeat = (visible: boolean) => {
      if (cancelled) return;
      void fetch(wsPath(workspaceId, "/presence"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contextType: resolvedContext.contextType,
          contextId: resolvedContext.contextId,
          route: resolvedContext.route,
          visible
        }),
        keepalive: true
      }).catch(() => undefined);
    };
    heartbeat(document.visibilityState === "visible");
    const timer = setInterval(() => {
      heartbeat(document.visibilityState === "visible");
    }, 30_000);
    const onVisibility = () => heartbeat(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [resolvedContext, workspaceId]);

  // Transparent idle policy: in-application interaction only, no OS monitoring.
  useEffect(() => {
    const touch = () => {
      lastInteractionRef.current = Date.now();
      idleActionRef.current = false;
      idleAskDismissedRef.current = false;
      setIdlePrompt(false);
      setIdleNotice(null);
    };
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    window.addEventListener("mousemove", touch, { passive: true });
    const timer = setInterval(() => {
      if (!session || session.state !== "RUNNING") return;
      const decision = decideIdleAction({
        idleSeconds: Math.floor((Date.now() - lastInteractionRef.current) / 1000),
        thresholdSeconds: preference.idleThresholdSeconds,
        graceSeconds: preference.idleGraceSeconds,
        action: preference.idleAction,
        timerRunning: true
      });
      if (decision === "PAUSE" && !idleActionRef.current) {
        idleActionRef.current = true;
        setIdleNotice("Timer paused after inactivity. Resume when you are back.");
        void pause().catch(() => undefined);
      } else if (decision === "ASK" && !idleAskDismissedRef.current) {
        setIdlePrompt(true);
      }
    }, 15_000);
    return () => {
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("mousemove", touch);
      clearInterval(timer);
    };
  }, [pause, preference, session]);

  // Context suggestion. It never silently reassigns a Task.
  useEffect(() => {
    if (!session || !resolvedContext || resolvedContext.contextType === "WORKSPACE") {
      setSuggestion(null);
      return;
    }
    const key = `${resolvedContext.contextType}:${resolvedContext.contextId}`;
    if (dismissedRef.current.has(key)) return;
    if (resolvedContext.contextType === "PROJECT" && session.project?.id === resolvedContext.contextId) {
      setSuggestion(null);
      return;
    }
    if (resolvedContext.contextType === "TASK" && session.task?.id === resolvedContext.contextId) {
      setSuggestion(null);
      return;
    }
    if (session.contexts.some((context) => `${context.contextType}:${context.contextId}` === key)) {
      setSuggestion(null);
      return;
    }
    if (
      preference.autoSwitchContext &&
      (resolvedContext.contextType === "PAPER" ||
        resolvedContext.contextType === "TOPIC" ||
        resolvedContext.contextType === "LIBRARY_RESOURCE") &&
      !autoAddedRef.current.has(key)
    ) {
      autoAddedRef.current.add(key);
      void addContext(resolvedContext).catch(() => undefined);
      setSuggestion(null);
      return;
    }
    setSuggestion(resolvedContext);
  }, [addContext, preference.autoSwitchContext, resolvedContext, session]);

  const value: ActivityContextValue = {
    workspaceId,
    session,
    serverNow,
    preference,
    elapsedSeconds,
    loading,
    error,
    idlePrompt,
    idleNotice,
    contextSuggestion: suggestion,
    refresh,
    start,
    pause,
    resume,
    stop,
    update,
    addContext,
    switchContext,
    keepContext,
    dismissIdle,
    dismissContext
  };

  return <ActivityContext.Provider value={value}>{children}</ActivityContext.Provider>;
}

export function useActivity(): ActivityContextValue {
  const context = useContext(ActivityContext);
  if (!context) {
    throw new Error("useActivity must be used inside ActivityProvider");
  }
  return context;
}
