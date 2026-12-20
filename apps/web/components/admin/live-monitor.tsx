"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { LOG_CATEGORIES, LOG_LEVELS, type LogRecord } from "@/lib/logging/types";

function recordKey(record: LogRecord): string {
  return [
    record.timestamp,
    record.event,
    record.requestId ?? "",
    record.jobId ?? "",
    record.userId ?? "",
    record.workspaceId ?? "",
    record.resourceId ?? "",
    record.message
  ].join("|");
}

type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected" | "stale";

export function LiveMonitor() {
  const t = useTranslations("admin");
  const [records, setRecords] = useState<LogRecord[]>([]);
  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [paused, setPaused] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<number | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [levelFilter, setLevelFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const recordsEmptyRef = useRef(true);
  const pausedRef = useRef(false);
  const pendingRef = useRef<LogRecord[]>([]);
  const cursorRef = useRef<string | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const attemptRef = useRef(0);
  const sourceRef = useRef<EventSource | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const appendRecord = useCallback((record: LogRecord) => {
    const key = recordKey(record);
    if (seenRef.current.has(key)) return;
    seenRef.current.add(key);
    if (seenRef.current.size > 2000) {
      seenRef.current = new Set([...seenRef.current].slice(-1000));
    }
    const timestamp = record.timestamp;
    if (!cursorRef.current || Date.parse(timestamp) > Date.parse(cursorRef.current)) {
      cursorRef.current = timestamp;
    }
    setLastEventAt(timestamp);
    setRecords((current) => [record, ...current].slice(0, 600));
  }, []);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    sourceRef.current?.close();
    setStatus((current) => (current === "connected" ? "reconnecting" : current === "connecting" ? "connecting" : "reconnecting"));
    const after = cursorRef.current;
    const url = `/api/admin/monitor/stream${after ? `?after=${encodeURIComponent(after)}` : ""}`;
    const source = new EventSource(url);
    sourceRef.current = source;
    source.onopen = () => {
      if (!mountedRef.current) return;
      attemptRef.current = 0;
      setAttempts(0);
      setStatus("connected");
      setLastHeartbeatAt(Date.now());
    };
    source.addEventListener("connected", () => {
      if (!mountedRef.current) return;
      setStatus("connected");
      setLastHeartbeatAt(Date.now());
    });
    source.addEventListener("heartbeat", (event) => {
      if (!mountedRef.current) return;
      try {
        const data = JSON.parse((event as MessageEvent).data) as { at?: string; cursor?: string | null };
        setLastHeartbeatAt(Date.now());
        setStatus("connected");
        if (data.cursor && (!cursorRef.current || Date.parse(data.cursor) > Date.parse(cursorRef.current))) {
          // Keep the newest server cursor only when local cursor is absent/stale.
          if (recordsEmptyRef.current) cursorRef.current = data.cursor;
        }
      } catch {
        // ignore malformed heartbeat
      }
    });
    source.addEventListener("log", (event) => {
      if (!mountedRef.current) return;
      try {
        const record = JSON.parse((event as MessageEvent).data) as LogRecord;
        if (pausedRef.current) {
          const key = recordKey(record);
          if (!seenRef.current.has(key)) {
            pendingRef.current.push(record);
            setPendingCount(pendingRef.current.length);
          }
        } else {
          appendRecord(record);
        }
      } catch {
        // ignore malformed record
      }
    });
    source.onerror = () => {
      if (!mountedRef.current) return;
      source.close();
      attemptRef.current += 1;
      const count = attemptRef.current;
      setAttempts(count);
      if (count >= 5) {
        setStatus("disconnected");
        return;
      }
      setStatus("reconnecting");
      retryTimerRef.current = window.setTimeout(() => connect(), Math.min(count * 1500, 6000));
    };
  }, [appendRecord]);

  useEffect(() => {
    recordsEmptyRef.current = records.length === 0;
  }, [records.length]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    void fetch("/api/admin/logs?limit=100", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { records?: LogRecord[] } | null) => {
        if (cancelled || !data?.records) return;
        const initial = [...data.records].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
        const seen = new Set<string>();
        for (const record of initial) {
          const key = recordKey(record);
          if (seen.has(key)) continue;
          seen.add(key);
          seenRef.current.add(key);
          if (!cursorRef.current || Date.parse(record.timestamp) > Date.parse(cursorRef.current)) {
            cursorRef.current = record.timestamp;
          }
        }
        setRecords((current) => {
          const merged = [...current];
          for (const record of initial) if (!merged.some((item) => recordKey(item) === recordKey(record))) merged.push(record);
          merged.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
          return merged.slice(0, 600);
        });
        if (initial[0]?.timestamp) setLastEventAt(initial[0].timestamp);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) connect();
      });
    return () => {
      cancelled = true;
      mountedRef.current = false;
      sourceRef.current?.close();
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [connect]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const heartbeat = lastHeartbeatAtRef.current;
      if (statusRef.current === "connected" && heartbeat && Date.now() - heartbeat > 20_000) {
        setStatus("stale");
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const statusRef = useRef(status);
  const lastHeartbeatAtRef = useRef(lastHeartbeatAt);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    lastHeartbeatAtRef.current = lastHeartbeatAt;
  }, [lastHeartbeatAt]);

  function togglePause() {
    if (paused) {
      pausedRef.current = false;
      setPaused(false);
      const pending = pendingRef.current;
      pendingRef.current = [];
      setPendingCount(0);
      for (const record of pending) appendRecord(record);
    } else {
      pausedRef.current = true;
      setPaused(true);
    }
  }

  const minLevelIndex = levelFilter ? LOG_LEVELS.indexOf(levelFilter as (typeof LOG_LEVELS)[number]) : -1;
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records.filter((record) => {
      if (minLevelIndex >= 0 && LOG_LEVELS.indexOf(record.level) < minLevelIndex) return false;
      if (categoryFilter && record.category !== categoryFilter) return false;
      if (needle) {
        const haystack = `${record.event} ${record.message} ${record.category} ${record.subsystem} ${JSON.stringify(record.metadata ?? {})}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [records, minLevelIndex, categoryFilter, search]);

  async function copyDiagnostic(record: LogRecord) {
    const key = recordKey(record);
    try {
      await navigator.clipboard.writeText(JSON.stringify(record, null, 2));
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  const statusLabelKey: Record<ConnectionState, string> = {
    connecting: "monitorStatusConnecting",
    connected: "monitorStatusConnected",
    reconnecting: "monitorStatusReconnecting",
    disconnected: "monitorStatusDisconnected",
    stale: "monitorStatusStale"
  };
  const statusClass =
    status === "connected"
      ? "border-success-border bg-success-surface text-success-deep"
      : status === "stale" || status === "reconnecting"
        ? "border-warning-border bg-warning-surface text-warning"
        : status === "disconnected"
          ? "border-danger-border bg-danger-surface text-danger-deep"
          : "border-border bg-surface text-muted";

  return (
    <div className="min-w-0 space-y-3" data-testid="live-monitor">
      <section className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border bg-white p-3 shadow-card">
        <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${statusClass}`} data-testid="monitor-status" role="status">
          {t(statusLabelKey[status])}
          {status === "reconnecting" ? ` (${attempts}/5)` : ""}
        </span>
        <span className="text-xs text-muted">{t("monitorLastEvent", { time: lastEventAt ? new Date(lastEventAt).toLocaleTimeString() : "—" })}</span>
        <span className="text-xs text-muted">{t("monitorBuffered", { count: records.length })}</span>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <button className="rounded border border-border px-2.5 py-1 text-xs hover:bg-raised" data-testid="monitor-pause" onClick={togglePause} type="button">
            {paused ? t("monitorResume", { count: pendingCount }) : t("monitorPause")}
          </button>
          <button className="rounded border border-border px-2.5 py-1 text-xs hover:bg-raised" data-testid="monitor-reconnect" onClick={() => { attemptRef.current = 0; connect(); }} type="button">
            {t("monitorReconnect")}
          </button>
        </div>
      </section>

      <section className="grid min-w-0 gap-2 rounded-lg border border-border bg-white p-3 shadow-card sm:flex sm:flex-wrap sm:items-end">
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("monitorMinLevel")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm sm:w-auto" data-testid="monitor-level" onChange={(event) => setLevelFilter(event.target.value)} value={levelFilter}>
            <option value="">{t("all")}</option>
            {LOG_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("category")}</span>
          <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm sm:w-auto" onChange={(event) => setCategoryFilter(event.target.value)} value={categoryFilter}>
            <option value="">{t("all")}</option>
            {LOG_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 text-xs sm:min-w-48">
          <span className="font-medium">{t("search")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setSearch(event.target.value)} placeholder={t("monitorSearchPlaceholder")} value={search} />
        </label>
        <span className="text-xs text-muted">{t("monitorShowing", { shown: visible.length, total: records.length })}</span>
      </section>

      <section className="rounded-lg border border-border bg-white shadow-card">
        {visible.length === 0 ? (
          <p className="p-4 text-sm text-muted">{t("monitorEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="monitor-events">
            {visible.map((record) => {
              const key = recordKey(record);
              const open = selectedKey === key;
              return (
                <li key={key}>
                  <button className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-start text-xs hover:bg-surface/60" onClick={() => setSelectedKey(open ? null : key)} type="button">
                    <span className="w-[9.5rem] shrink-0 font-mono text-[11px] text-muted">{new Date(record.timestamp).toLocaleTimeString()}</span>
                    <span className={`w-14 shrink-0 font-mono text-[11px] font-semibold ${record.level === "ERROR" || record.level === "CRITICAL" ? "text-danger" : record.level === "WARN" ? "text-warning" : "text-muted"}`}>{record.level}</span>
                    <span className="w-36 shrink-0 truncate font-mono text-[11px] text-muted">{record.category}</span>
                    <span className="min-w-0 flex-1 truncate"><span className="font-mono">{record.event}</span> · {record.message}</span>
                  </button>
                  {open ? (
                    <div className="border-t border-border/60 bg-surface/40 p-3 text-[11px]">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-semibold">{t("monitorDetail")}</span>
                        <button className="rounded border border-border px-2 py-1 text-[11px] hover:bg-raised" onClick={() => void copyDiagnostic(record)} type="button">
                          {copiedKey === key ? t("copied") : t("copyDiagnostic")}
                        </button>
                      </div>
                      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                        {(["subsystem", "service", "environment", "outcome", "requestId", "traceId", "jobId", "userId", "workspaceId", "resourceType", "resourceId", "operation", "durationMs"] as const).map((field) =>
                          record[field] !== undefined ? (
                            <div className="flex gap-1" key={field}><dt className="text-muted">{field}:</dt><dd className="break-all font-mono" dir="ltr">{String(record[field])}</dd></div>
                          ) : null
                        )}
                      </dl>
                      {record.error ? (
                        <pre className="mt-2 overflow-x-auto rounded border border-border bg-canvas/60 p-2 font-mono text-[11px]" dir="ltr">{JSON.stringify(record.error, null, 2)}</pre>
                      ) : null}
                      {record.metadata ? (
                        <pre className="mt-2 overflow-x-auto rounded border border-border bg-canvas/60 p-2 font-mono text-[11px]" dir="ltr">{JSON.stringify(record.metadata, null, 2)}</pre>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
