"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  GalaxyEdgeDto,
  GalaxyExplorationDto,
  GalaxyNeighborhoodDto,
  GalaxyPaperDto,
  GalaxyTaskSummaryDto
} from "@/lib/galaxy/dto";
import type { PublicProviderStatus } from "@/lib/galaxy/types";
import type { GalaxyExpandMode } from "@/lib/galaxy/expansion-task";
import {
  computeGalaxyLayout,
  defaultNodeFilters,
  filterGalaxyGraph,
  mergeNeighborhood,
  type GalaxyCameraCommand,
  type GalaxyCameraState,
  type GalaxyNodeFilters
} from "@/lib/galaxy/model";
import {
  buildGalaxyHref,
  galaxyReturnLabelKey as returnLabelKey,
  type GalaxyOrigin
} from "@/lib/galaxy/navigation";
import { providerDisplayName, providerErrorLabel } from "@/lib/galaxy/ui";
import { GalaxyCanvas } from "./galaxy-canvas";
import { GalaxyFallback2D } from "./galaxy-fallback";
import { GalaxyLegend } from "./galaxy-legend";
import { GalaxyPaperList } from "./galaxy-paper-list";
import { GalaxySearchPanel } from "./galaxy-search-panel";
import { GalaxyFiltersPanel } from "./galaxy-filters-panel";
import { GalaxyInspector } from "./galaxy-inspector";
import { GalaxyProvidersPanel } from "./galaxy-providers-panel";
import { GalaxySavedPanel } from "./galaxy-saved-panel";
import { consumePortalEntry, markLibraryReturn } from "./session-state";
import { DOCUMENT_PALETTE } from "./galaxy-paper";

type LeftTab = "list" | "search" | "filters";
type Notice = {
  readonly key: string;
  readonly providerErrors?: ReadonlyArray<{ provider: string; code: string }>;
  readonly tone: "info" | "warning";
};

function originLabelKey(source: GalaxyOrigin["source"]): string {
  if (source === "library") return "originLibraryLabel";
  if (source === "journey") return "originJourneyLabel";
  if (source === "paper") return "originPaperLabel";
  return "originDirectLabel";
}

export function GalaxyExplorer({
  workspaceId,
  initialPaperId,
  origin,
  returnHref,
  autoExpand,
  enteredFromPortal,
  workspaceWritable
}: {
  workspaceId: string;
  initialPaperId: string | null;
  origin: GalaxyOrigin;
  returnHref: string;
  autoExpand: boolean;
  enteredFromPortal: boolean;
  workspaceWritable: boolean;
}) {
  const t = useTranslations("galaxy");
  const [graph, setGraph] = useState<{
    nodes: Map<string, GalaxyPaperDto>;
    edges: Map<string, GalaxyEdgeDto>;
  }>(() => ({ nodes: new Map(), edges: new Map() }));
  const [focalId, setFocalId] = useState<string | null>(initialPaperId);
  const [selectedId, setSelectedId] = useState<string | null>(initialPaperId);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [providers, setProviders] = useState<PublicProviderStatus[]>([]);
  const [pendingTasks, setPendingTasks] = useState<GalaxyTaskSummaryDto[]>([]);
  const [loading, setLoading] = useState(Boolean(initialPaperId));
  const [errorKey, setErrorKey] = useState<"notFound" | "loadError" | null>(null);
  const [filters, setFilters] = useState<GalaxyNodeFilters>(() => defaultNodeFilters());
  const [leftTab, setLeftTab] = useState<LeftTab>("list");
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [drawer, setDrawer] = useState<"sources" | "saved" | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(initialPaperId ? [initialPaperId] : [])
  );
  const [expandingPaperId, setExpandingPaperId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMessageKey, setSaveMessageKey] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [entering, setEntering] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<GalaxyCameraCommand | null>(null);
  const [historyCount, setHistoryCount] = useState(0);

  const mountedRef = useRef(true);
  const cameraTickRef = useRef(0);
  const cameraStateRef = useRef<GalaxyCameraState | null>(null);
  const cameraHistoryRef = useRef<GalaxyCameraState[]>([]);
  const autoExpandedRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (enteredFromPortal || consumePortalEntry()) {
      setEntering(true);
      const timer = window.setTimeout(() => setEntering(false), 700);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [enteredFromPortal]);

  useEffect(() => {
    try {
      const probe = document.createElement("canvas");
      const context = (probe.getContext("webgl2") ??
        probe.getContext("webgl")) as WebGLRenderingContext | null;
      if (!context) {
        setWebglUnavailable(true);
        return;
      }
      context.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      setWebglUnavailable(true);
    }
  }, []);

  const dispatchCamera = useCallback((command: Omit<GalaxyCameraCommand, "tick">) => {
    cameraTickRef.current += 1;
    setCameraCommand({ ...command, tick: cameraTickRef.current });
  }, []);

  const fetchNeighborhood = useCallback(
    async (
      paperId: string,
      options: { reset?: boolean; select?: boolean } = {}
    ): Promise<GalaxyNeighborhoodDto | null> => {
      if (options.reset) {
        setLoading(true);
        setErrorKey(null);
      }
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/galaxy?paperId=${encodeURIComponent(paperId)}&limit=48`,
          { headers: { accept: "application/json" } }
        );
        if (!response.ok) {
          if (mountedRef.current && options.reset) {
            setErrorKey(response.status === 404 ? "notFound" : "loadError");
            setLoading(false);
          }
          return null;
        }
        const data = (await response.json()) as GalaxyNeighborhoodDto;
        if (!mountedRef.current) return data;
        setGraph((previous) => {
          const base = options.reset
            ? { nodes: new Map<string, GalaxyPaperDto>(), edges: new Map<string, GalaxyEdgeDto>() }
            : previous;
          return mergeNeighborhood(base, data);
        });
        setProviders([...data.providers]);
        setPendingTasks([...data.pendingTasks]);
        setExpandedIds((previous) => new Set(previous).add(paperId));
        if (options.reset) {
          setFocalId(paperId);
          setSelectedId(paperId);
          setLoading(false);
          setErrorKey(null);
        }
        return data;
      } catch {
        if (mountedRef.current && options.reset) {
          setErrorKey("loadError");
          setLoading(false);
        }
        return null;
      }
    },
    [workspaceId]
  );

  const formatNotice = useCallback(
    (entry: Notice | null): { text: string; tone: "info" | "warning" } | null => {
      if (!entry) return null;
      if (entry.key === "expandProviderWarning" && entry.providerErrors) {
        const details = entry.providerErrors
          .map(
            (error) =>
              `${providerDisplayName(t, error.provider)}: ${providerErrorLabel(t, error.code)}`
          )
          .join(", ");
        return { text: t("expandProviderWarning", { details }), tone: entry.tone };
      }
      return { text: t(entry.key), tone: entry.tone };
    },
    [t]
  );

  const pollExpansion = useCallback(
    async (paperId: string, attempt: number) => {
      if (!mountedRef.current) return;
      const data = await fetchNeighborhood(paperId);
      if (!mountedRef.current || !data) {
        setExpandingPaperId(null);
        return;
      }
      const stillPending = data.pendingTasks.some((task) => task.paperId === paperId);
      if (stillPending && attempt < 10) {
        pollTimerRef.current = setTimeout(
          () => void pollExpansion(paperId, attempt + 1),
          1200
        );
        return;
      }
      setExpandingPaperId(null);
      if (stillPending) {
        setNotice({ key: "expandQueued", tone: "info" });
        return;
      }
      const latest = data.recentTasks.find((task) => task.paperId === paperId);
      if (latest?.status === "FAILED") {
        setNotice({ key: "expandTaskFailed", tone: "warning" });
      } else if (latest?.result?.providerErrors && latest.result.providerErrors.length > 0) {
        setNotice({
          key: "expandProviderWarning",
          providerErrors: latest.result.providerErrors,
          tone: "warning"
        });
      } else if (latest?.status === "COMPLETED") {
        setNotice({ key: "expandComplete", tone: "info" });
      } else {
        setNotice({ key: "expandNone", tone: "info" });
      }
    },
    [fetchNeighborhood]
  );

  const expandNeighborhood = useCallback(
    async (paperId: string, modes: readonly GalaxyExpandMode[]) => {
      if (!workspaceWritable) {
        setNotice({ key: "expandNeedsWritable", tone: "warning" });
        return;
      }
      setNotice(null);
      setSaveMessageKey(null);
      setExpandingPaperId(paperId);
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/galaxy/expand`,
          {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ paperId, modes })
          }
        );
        if (!response.ok) {
          setExpandingPaperId(null);
          setNotice({ key: "expandTaskFailed", tone: "warning" });
          await fetchNeighborhood(paperId);
          return;
        }
        const payload = (await response.json()) as {
          queued?: boolean;
          task?: { id: string; status: string };
        };
        await fetchNeighborhood(paperId);
        if (payload.queued === false) {
          setExpandingPaperId(null);
          setNotice({ key: "expandNone", tone: "info" });
          return;
        }
        void pollExpansion(paperId, 0);
      } catch {
        setExpandingPaperId(null);
        setNotice({ key: "expandTaskFailed", tone: "warning" });
      }
    },
    [fetchNeighborhood, pollExpansion, workspaceId, workspaceWritable]
  );

  useEffect(() => {
    if (!initialPaperId) {
      setLoading(false);
      return;
    }
    void (async () => {
      const data = await fetchNeighborhood(initialPaperId, { reset: true });
      if (
        data &&
        autoExpand &&
        !autoExpandedRef.current &&
        mountedRef.current
      ) {
        autoExpandedRef.current = true;
        void expandNeighborhood(initialPaperId, [
          "REFERENCES",
          "CITATIONS",
          "RELATED",
          "SIMILAR"
        ]);
      }
    })();
  }, [initialPaperId, autoExpand, fetchNeighborhood, expandNeighborhood]);

  const pushCameraState = useCallback(() => {
    const state = cameraStateRef.current;
    if (!state) return;
    const history = cameraHistoryRef.current;
    history.push({
      position: [...state.position] as [number, number, number],
      target: [...state.target] as [number, number, number]
    });
    if (history.length > 20) history.shift();
    setHistoryCount(history.length);
  }, []);

  const handleCameraState = useCallback((state: GalaxyCameraState) => {
    cameraStateRef.current = state;
  }, []);

  const updateUrlPaper = useCallback((paperId: string) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("paperId", paperId);
    url.searchParams.delete("expand");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, []);

  const focusPaper = useCallback(
    async (paperId: string) => {
      setNotice(null);
      setSaveMessageKey(null);
      const data = await fetchNeighborhood(paperId);
      if (!mountedRef.current || !data) return;
      setFocalId(paperId);
      setSelectedId(paperId);
      setMobilePanelOpen(false);
      setMobileInspectorOpen(false);
      setDrawer(null);
      updateUrlPaper(paperId);
      dispatchCamera({ kind: "focus", paperId });
    },
    [dispatchCamera, fetchNeighborhood, updateUrlPaper]
  );

  const selectGraphNode = useCallback(
    (paperId: string) => {
      setSelectedId(paperId);
      setSaveMessageKey(null);
      setLeftTab("list");
      setMobilePanelOpen(false);
      setMobileInspectorOpen(true);
      dispatchCamera({ kind: "focus", paperId });
    },
    [dispatchCamera]
  );

  const selectPaper = useCallback((paperId: string | null) => {
    setSelectedId(paperId);
    setSaveMessageKey(null);
    setMobilePanelOpen(false);
    setMobileInspectorOpen(Boolean(paperId));
  }, []);

  const focusCameraOnSelected = useCallback(() => {
    const target = selectedId ?? focalId;
    if (!target) return;
    pushCameraState();
    dispatchCamera({ kind: "focus", paperId: target });
  }, [dispatchCamera, focalId, pushCameraState, selectedId]);

  const cameraBack = useCallback(() => {
    const state = cameraHistoryRef.current.pop();
    if (!state) return;
    setHistoryCount(cameraHistoryRef.current.length);
    dispatchCamera({ kind: "restore", state });
  }, [dispatchCamera]);

  const resetView = useCallback(() => {
    pushCameraState();
    dispatchCamera({ kind: "reset" });
  }, [dispatchCamera, pushCameraState]);

  const zoomView = useCallback(
    (factor: number) => {
      dispatchCamera({ kind: "zoom", factor });
    },
    [dispatchCamera]
  );

  const savePaper = useCallback(
    async (paperId: string) => {
      setSaveBusy(true);
      setSaveMessageKey(null);
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/galaxy/save`,
          {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ paperId })
          }
        );
        const payload = (await response.json().catch(() => null)) as
          | { saved?: boolean; duplicate?: boolean; error?: string }
          | null;
        if (!response.ok) throw new Error("save failed");
        setSaveMessageKey(payload?.duplicate ? "inspectSaveDuplicate" : "inspectSaved");
        setGraph((previous) => {
          const node = previous.nodes.get(paperId);
          if (!node) return previous;
          const nodes = new Map(previous.nodes);
          nodes.set(paperId, { ...node, inLibrary: true });
          return { ...previous, nodes };
        });
      } catch {
        setSaveMessageKey("inspectSaveError");
      } finally {
        setSaveBusy(false);
      }
    },
    [workspaceId]
  );

  const refreshProviders = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/galaxy/providers`,
        { headers: { accept: "application/json" } }
      );
      if (!response.ok) return;
      const payload = (await response.json()) as { providers: PublicProviderStatus[] };
      if (mountedRef.current) setProviders(payload.providers);
    } catch {
      // Existing provider statuses remain displayed.
    }
  }, [workspaceId]);

  const openSession = useCallback(
    (session: GalaxyExplorationDto) => {
      void focusPaper(session.focalPaperId);
    },
    [focusPaper]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "/") {
        event.preventDefault();
        setLeftTab("search");
        if (window.innerWidth < 1024) setMobilePanelOpen(true);
        window.setTimeout(() => {
          document.getElementById("galaxy-search-input")?.focus();
        }, 0);
      } else if (event.key.toLowerCase() === "f") {
        focusCameraOnSelected();
      } else if (event.key.toLowerCase() === "r") {
        resetView();
      } else if (event.key === "+" || event.key === "=") {
        zoomView(0.82);
      } else if (event.key === "-") {
        zoomView(1.22);
      } else if (event.key === "Escape") {
        if (drawer) setDrawer(null);
        else if (mobilePanelOpen) setMobilePanelOpen(false);
        else {
          setSelectedId(null);
          setMobileInspectorOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    drawer,
    focalId,
    focusCameraOnSelected,
    mobilePanelOpen,
    resetView,
    selectedId,
    zoomView
  ]);

  const allNodes = useMemo(() => [...graph.nodes.values()], [graph.nodes]);
  const allEdges = useMemo(() => [...graph.edges.values()], [graph.edges]);
  const focalNode = focalId ? graph.nodes.get(focalId) ?? null : null;
  const selectedPaper = selectedId ? graph.nodes.get(selectedId) ?? null : null;
  const filtered = useMemo(
    () => filterGalaxyGraph(allNodes, allEdges, filters, focalId ?? ""),
    [allNodes, allEdges, filters, focalId]
  );
  const positions = useMemo(
    () => computeGalaxyLayout(allNodes, allEdges, focalId ?? ""),
    [allNodes, allEdges, focalId]
  );
  const providerOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const provider of providers) {
      if (provider.id === "INTERNAL") continue;
      options.set(provider.slug, t(provider.nameKey));
    }
    for (const node of allNodes) {
      for (const slug of node.providers) {
        if (!options.has(slug)) options.set(slug, providerDisplayName(t, slug));
      }
    }
    return [...options.entries()].map(([slug, label]) => ({ slug, label }));
  }, [allNodes, providers, t]);
  const activeFilterCount =
    (filters.types.size !== 8 ? 1 : 0) +
    (filters.minYear !== null ? 1 : 0) +
    (filters.maxYear !== null ? 1 : 0) +
    (filters.author.trim() ? 1 : 0) +
    (filters.venue.trim() ? 1 : 0) +
    (filters.provider ? 1 : 0);

  const noticeView = formatNotice(notice);
  const leftPanelContent = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        aria-label={t("mobilePanelLabel")}
        className="flex shrink-0 gap-1 border-b border-[#b8955a]/18 p-2"
        role="tablist"
      >
        {(["list", "search", "filters"] as const).map((tab) => (
          <button
            aria-selected={leftTab === tab}
            className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors ${
              leftTab === tab ? "bg-accent/12 text-accent" : "text-muted hover:bg-raised/50 hover:text-ink"
            }`}
            data-testid={`galaxy-tab-${tab}`}
            key={tab}
            onClick={() => setLeftTab(tab)}
            role="tab"
            type="button"
          >
            {tab === "list"
              ? t("toggleList")
              : tab === "search"
                ? t("panelSearch")
                : t("toggleFilters")}
          </button>
        ))}
        <button
          aria-label={t("closePanel")}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink lg:hidden"
          onClick={() => setMobilePanelOpen(false)}
          type="button"
        >
          ×
        </button>
      </div>
      {leftTab === "list" ? (
        <GalaxyPaperList
          allNodeCount={allNodes.length}
          edges={allEdges}
          focalId={focalId ?? ""}
          hoveredId={hoveredId}
          onHover={setHoveredId}
          onSelect={selectPaper}
          selectedId={selectedId}
          visibleNodes={filtered.visibleNodes}
        />
      ) : leftTab === "search" ? (
        <GalaxySearchPanel
          graphNodes={allNodes}
          onFocusPaper={(paperId) => void focusPaper(paperId)}
          onSelectGraphNode={selectGraphNode}
          workspaceId={workspaceId}
        />
      ) : (
        <GalaxyFiltersPanel
          filters={filters}
          onChange={setFilters}
          providerOptions={providerOptions}
        />
      )}
    </div>
  );

  return (
    <div
      className={`rf-galaxy-atlas fixed inset-0 z-[60] flex flex-col bg-[#040812] text-ink ${
        entering && !reducedMotion ? "galaxy-enter" : ""
      }`}
      data-origin={origin.source}
      data-paper-id={focalId ?? ""}
      data-testid="galaxy-explorer"
      data-workspace-id={workspaceId}
    >
      <header className="relative z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#b8955a]/20 bg-[#050b16]/95 px-3 py-2 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#b8955a]/30 bg-[#0a1424]/60 px-2.5 py-1.5 text-[11px] font-medium text-ink transition-colors hover:border-accent/50 hover:text-accent"
            data-testid="galaxy-return"
            href={returnHref}
            onClick={() => {
              if (origin.source === "library") markLibraryReturn();
            }}
          >
            <span aria-hidden="true" className="rtl:rotate-180">
              ←
            </span>
            {t(returnLabelKey(origin))}
          </Link>
          <div className="min-w-0">
            <p className="rf-galaxy-eyebrow truncate text-[11px] font-semibold uppercase tracking-[0.16em]">
              {t(originLabelKey(origin.source))}
            </p>
            <h1 className="rf-galaxy-serif truncate text-[15px] font-semibold tracking-tight text-ink sm:text-lg">
              {t("title")}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[#b8955a]/25 bg-[#0a1424]/50 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-accent/45 hover:text-ink"
            data-testid="galaxy-open-sources"
            onClick={() => setDrawer(drawer === "sources" ? null : "sources")}
            type="button"
          >
            {t("providersOpen")}
          </button>
          <button
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[#b8955a]/25 bg-[#0a1424]/50 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-accent/45 hover:text-ink"
            data-testid="galaxy-open-saved"
            onClick={() => setDrawer(drawer === "saved" ? null : "saved")}
            type="button"
          >
            {t("panelSaved")}
          </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <aside
          className={`${
            mobilePanelOpen
              ? "absolute inset-x-2 bottom-20 top-3 z-40 flex"
              : "hidden"
          } rf-galaxy-panel flex-col overflow-hidden rounded-xl border shadow-overlay backdrop-blur lg:static lg:inset-auto lg:z-auto lg:flex lg:w-[304px] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-e lg:border-[#b8955a]/18 lg:shadow-none`}
          data-testid="galaxy-left-panel"
        >
          {leftPanelContent}
        </aside>

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {loading && !focalNode ? (
            <div className="absolute inset-0 flex items-center justify-center" role="status">
              <div className="flex flex-col items-center gap-4 text-muted">
                <svg
                  aria-hidden="true"
                  className="rf-galaxy-loading-mark h-20 w-20"
                  viewBox="0 0 80 80"
                >
                  <g fill="none" stroke={DOCUMENT_PALETTE.gold} strokeOpacity="0.55">
                    <circle cx="40" cy="40" r="31" strokeWidth="0.8" />
                    <circle cx="40" cy="40" r="24" strokeWidth="0.6" strokeDasharray="1.5 4" />
                  </g>
                  <g className="rf-galaxy-loading-orbit">
                    <path
                      d="M40 5 L42.6 37.4 L75 40 L42.6 42.6 L40 75 L37.4 42.6 L5 40 L37.4 37.4 Z"
                      fill={DOCUMENT_PALETTE.gold}
                      fillOpacity="0.55"
                    />
                    <path
                      d="M40 12 L41.8 38.2 L68 40 L41.8 41.8 L40 68 L38.2 41.8 L12 40 L38.2 38.2 Z"
                      fill={DOCUMENT_PALETTE.parchment}
                      fillOpacity="0.85"
                    />
                    <path
                      d="M40 22 H48 V50 H40 Z"
                      fill={DOCUMENT_PALETTE.cloth}
                      stroke={DOCUMENT_PALETTE.gold}
                      strokeWidth="0.8"
                    />
                    <path
                      d="M41.5 25 H46.5 M41.5 29 H45.5 M41.5 33 H46"
                      stroke={DOCUMENT_PALETTE.inkBrown}
                      strokeWidth="0.8"
                    />
                  </g>
                </svg>
                <p className="rf-galaxy-serif text-sm text-ivory/85">{t("loadingGalaxy")}</p>
              </div>
            </div>
          ) : errorKey ? (
            <div className="absolute inset-0 flex items-center justify-center p-6" role="alert">
              <div className="rf-galaxy-panel max-w-md rounded-xl border p-5 text-center shadow-overlay">
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3 h-px w-16 bg-gradient-to-r from-transparent via-[#b8955a]/70 to-transparent"
                />
                <h2 className="rf-galaxy-serif text-lg font-semibold text-ink">
                  {errorKey === "notFound" ? t("notFoundTitle") : t("loadError")}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  {errorKey === "notFound" ? t("notFoundBody") : t("loadErrorHint")}
                </p>
                {errorKey === "loadError" && initialPaperId ? (
                  <button
                    className="mt-4 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-[#04121a] transition-opacity hover:opacity-90"
                    onClick={() => void fetchNeighborhood(initialPaperId, { reset: true })}
                    type="button"
                  >
                    {t("retry")}
                  </button>
                ) : null}
              </div>
            </div>
          ) : focalNode ? (
            <>
              <div className="absolute inset-0" data-testid="galaxy-stage">
                {webglUnavailable ? (
                  <GalaxyFallback2D
                    cameraCommand={cameraCommand}
                    edges={filtered.visibleEdges}
                    focalId={focalId ?? ""}
                    hoveredId={hoveredId}
                    nodes={filtered.visibleNodes}
                    onCameraState={handleCameraState}
                    onHover={setHoveredId}
                    onSelect={selectPaper}
                    positions={positions}
                    reducedMotion={reducedMotion}
                    selectedId={selectedId}
                  />
                ) : (
                  <GalaxyCanvas
                    cameraCommand={cameraCommand}
                    edges={filtered.visibleEdges}
                    focalId={focalId ?? ""}
                    hoveredId={hoveredId}
                    nodes={filtered.visibleNodes}
                    onCameraState={handleCameraState}
                    onHover={setHoveredId}
                    onSelect={selectPaper}
                    onWebGLUnavailable={() => setWebglUnavailable(true)}
                    positions={positions}
                    reducedMotion={reducedMotion}
                    selectedId={selectedId}
                  />
                )}
              </div>
              <div
                aria-hidden="true"
                className="rf-galaxy-atlas-frame pointer-events-none absolute inset-0 z-[3]"
              />
              <div className="pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(ellipse_at_center,transparent_48%,rgba(2,6,14,0.46)_100%)]" />

              {webglUnavailable ? (
                <p
                  className="rf-galaxy-panel absolute start-3 top-3 z-20 max-w-[300px] rounded-md border px-2.5 py-1.5 text-[11px] leading-snug text-muted shadow-overlay backdrop-blur"
                  data-testid="galaxy-fallback-notice"
                  role="status"
                >
                  {t("viewFallbackNotice")}
                </p>
              ) : null}

              {noticeView ? (
                <div
                  className={`absolute start-1/2 top-3 z-30 flex max-w-[min(520px,90%)] -translate-x-1/2 items-start gap-2 rounded-md border px-3 py-1.5 text-[11px] shadow-overlay backdrop-blur rtl:translate-x-1/2 ${
                    noticeView.tone === "warning"
                      ? "border-warning-border bg-warning-surface/92 text-warning"
                      : "border-[#b8955a]/35 bg-[#060d1a]/92 text-ivory"
                  }`}
                  data-testid="galaxy-notice"
                  role="status"
                >
                  <span>{noticeView.text}</span>
                  <button
                    aria-label={t("closePanel")}
                    className="shrink-0 underline"
                    onClick={() => setNotice(null)}
                    type="button"
                  >
                    ×
                  </button>
                </div>
              ) : null}

              {pendingTasks.length > 0 ? (
                <div
                  className="rf-galaxy-panel absolute start-1/2 top-12 z-20 flex -translate-x-1/2 items-center gap-2 rounded-md border px-2.5 py-1.5 text-[11px] text-lapis shadow-overlay backdrop-blur rtl:translate-x-1/2"
                  data-testid="galaxy-expand-pending"
                  role="status"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-lapis" />
                  {t("expandQueued")}
                </div>
              ) : null}

              <div className="rf-galaxy-panel absolute start-3 top-3 z-20 hidden max-w-[340px] rounded-lg border px-3 py-2.5 shadow-overlay backdrop-blur md:block">
                <p className="rf-galaxy-eyebrow mb-1 text-[11px] font-semibold uppercase tracking-[0.16em]">
                  {t("focalBadge")}
                </p>
                <p
                  className="rf-galaxy-serif text-[13px] font-semibold leading-snug text-ink"
                  data-testid="galaxy-focal-title"
                >
                  {focalNode.title}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {focalNode.year ?? t("yearUnknown")}
                  {focalNode.venue ? ` · ${focalNode.venue}` : ""}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-muted/80">
                  {t("nodeListCount", {
                    visible: filtered.visibleNodes.length,
                    total: allNodes.length
                  })}
                  {activeFilterCount > 0
                    ? ` · ${t("filtersHidden", {
                        nodes: filtered.hiddenNodeCount,
                        edges: filtered.hiddenEdgeCount
                      })}`
                    : ""}
                </p>
              </div>

              <div className="pointer-events-auto absolute bottom-3 start-3 z-20 hidden xl:block">
                <GalaxyLegend compact />
              </div>

              <div
                aria-label={t("controlsLabel")}
                className="rf-galaxy-panel absolute bottom-[68px] start-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-lg border p-1 shadow-overlay backdrop-blur lg:bottom-3 rtl:translate-x-1/2"
                role="group"
              >
                <button
                  aria-label={t("zoomIn")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-base text-muted transition-colors hover:bg-raised hover:text-ink"
                  data-testid="galaxy-zoom-in"
                  onClick={() => zoomView(0.82)}
                  title={t("zoomIn")}
                  type="button"
                >
                  +
                </button>
                <button
                  aria-label={t("zoomOut")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-base text-muted transition-colors hover:bg-raised hover:text-ink"
                  data-testid="galaxy-zoom-out"
                  onClick={() => zoomView(1.22)}
                  title={t("zoomOut")}
                  type="button"
                >
                  −
                </button>
                <button
                  aria-label={t("focusSelected")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
                  data-testid="galaxy-focus-selected"
                  disabled={!selectedId && !focalId}
                  onClick={focusCameraOnSelected}
                  title={t("focusSelected")}
                  type="button"
                >
                  ◎
                </button>
                <button
                  aria-label={t("resetView")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-xs text-muted transition-colors hover:bg-raised hover:text-ink"
                  data-testid="galaxy-reset-view"
                  onClick={resetView}
                  title={t("resetView")}
                  type="button"
                >
                  ⌂
                </button>
                <button
                  aria-label={t("cameraBack")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-sm text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
                  data-testid="galaxy-camera-back"
                  disabled={historyCount === 0}
                  onClick={cameraBack}
                  title={t("cameraBack")}
                  type="button"
                >
                  ↶
                </button>
              </div>

              <p className="pointer-events-none absolute bottom-3 end-3 z-10 hidden max-w-[260px] text-end text-[11px] leading-relaxed text-muted/70 2xl:block">
                {t("keyboardHelp")}
              </p>

              <nav
                aria-label={t("mobilePanelLabel")}
                className="absolute inset-x-0 bottom-0 z-30 flex items-center justify-center gap-1 border-t border-[#b8955a]/20 bg-[#050b16]/95 px-2 py-1.5 backdrop-blur lg:hidden"
              >
                {(["list", "search", "filters"] as const).map((tab) => (
                  <button
                    className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-md px-2 text-[11px] font-medium ${
                      mobilePanelOpen && leftTab === tab
                        ? "bg-accent/12 text-accent"
                        : "text-muted"
                    }`}
                    data-testid={`galaxy-mobile-tab-${tab}`}
                    key={tab}
                    onClick={() => {
                      setLeftTab(tab);
                      setMobilePanelOpen(true);
                    }}
                    type="button"
                  >
                    {tab === "list"
                      ? t("toggleList")
                      : tab === "search"
                        ? t("panelSearch")
                        : t("toggleFilters")}
                  </button>
                ))}
                <button
                  className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md px-2 text-[11px] font-medium text-muted"
                  onClick={() => setDrawer("sources")}
                  type="button"
                >
                  {t("providersOpen")}
                </button>
              </nav>
            </>
          ) : (
            <div className="rf-galaxy-atlas absolute inset-0 flex items-center justify-center overflow-y-auto p-4">
              <div className="rf-galaxy-panel w-full max-w-md rounded-xl border p-4 shadow-overlay">
                <div
                  aria-hidden="true"
                  className="mb-3 flex items-center gap-2 text-[#b8955a]/70"
                >
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#b8955a]/50" />
                  <span className="text-xs">✦</span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#b8955a]/50" />
                </div>
                <p className="rf-galaxy-eyebrow text-[11px] font-semibold uppercase tracking-[0.18em]">
                  {t("title")}
                </p>
                <h2 className="rf-galaxy-serif mt-1 text-xl font-semibold">{t("emptyGalaxyTitle")}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">
                  {t("emptyGalaxySubtitle")}
                </p>
                <div className="mt-3 h-[340px] overflow-hidden rounded-lg border border-[#b8955a]/20 bg-surface/40">
                  <GalaxySearchPanel
                    graphNodes={allNodes}
                    onFocusPaper={(paperId) => void focusPaper(paperId)}
                    onSelectGraphNode={selectGraphNode}
                    workspaceId={workspaceId}
                  />
                </div>
              </div>
            </div>
          )}
        </main>

        {selectedPaper ? (
          <aside
            className={`${
              mobileInspectorOpen
                ? "absolute inset-x-2 bottom-[68px] top-16 z-40 flex"
                : "hidden"
            } rf-galaxy-panel flex-col overflow-hidden rounded-xl border shadow-overlay backdrop-blur xl:static xl:inset-auto xl:z-auto xl:flex xl:w-[344px] xl:shrink-0 xl:rounded-none xl:border-0 xl:border-s xl:border-[#b8955a]/18 xl:shadow-none`}
            data-testid="galaxy-inspector-panel"
          >
            <GalaxyInspector
              edges={allEdges}
              expandingPaperId={expandingPaperId}
              focalId={focalId ?? ""}
              nodesById={graph.nodes}
              onCameraFocus={(paperId) => {
                pushCameraState();
                dispatchCamera({ kind: "focus", paperId });
              }}
              onClose={() => {
                setSelectedId(null);
                setMobileInspectorOpen(false);
              }}
              onExploreFrom={(paperId) => void focusPaper(paperId)}
              onExpand={(paperId, modes) => void expandNeighborhood(paperId, modes)}
              onSave={(paperId) => void savePaper(paperId)}
              onSelectPaper={(paperId) => {
                setSelectedId(paperId);
                dispatchCamera({ kind: "focus", paperId });
              }}
              paper={selectedPaper}
              saveBusy={saveBusy}
              saveMessageKey={saveMessageKey}
              writable={workspaceWritable}
            />
          </aside>
        ) : null}

        {drawer ? (
          <aside
            className="rf-galaxy-panel absolute inset-y-0 end-0 z-50 flex w-full max-w-[420px] flex-col border-s shadow-overlay backdrop-blur"
            data-testid={`galaxy-drawer-${drawer}`}
          >
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <p className="rf-galaxy-eyebrow text-[11px] font-semibold uppercase tracking-[0.16em]">
                {drawer === "sources" ? t("providersTitle") : t("sessionsTitle")}
              </p>
              <button
                aria-label={t("closePanel")}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink"
                data-testid="galaxy-drawer-close"
                onClick={() => setDrawer(null)}
                type="button"
              >
                ×
              </button>
            </div>
            {drawer === "sources" ? (
              <GalaxyProvidersPanel
                initialProviders={providers}
                onProvidersChanged={() => void refreshProviders()}
                workspaceId={workspaceId}
              />
            ) : (
              <GalaxySavedPanel
                expandedPaperIds={[...expandedIds]}
                filters={{
                  relationshipTypes: [...filters.types],
                  minYear: filters.minYear,
                  maxYear: filters.maxYear,
                  author: filters.author,
                  venue: filters.venue,
                  provider: filters.provider
                }}
                focalPaperId={focalId}
                onOpenSession={openSession}
                workspaceId={workspaceId}
              />
            )}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

// Re-export for integration wrappers that need a validated Galaxy link.
export { buildGalaxyHref };
