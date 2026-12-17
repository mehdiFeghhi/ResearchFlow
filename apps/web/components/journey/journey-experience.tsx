"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  JourneyEntityTypeValue,
  JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import type {
  JourneyDto,
  JourneyLayoutPositionDto,
  JourneySnapshotDto
} from "@/lib/journey";
import { JourneyWorkstation } from "@/components/journey-workstation";
import { JourneyAtlas } from "@/components/journey/journey-atlas";
import { JOURNEY_ART_DIRECTION } from "@/components/journey/journey-universe";
import { NodeReportPanel } from "@/components/journey/node-report-panel";
import {
  ENTITY_ORDER,
  LAYOUT_NUDGE_STEP,
  STATUS_ORDER,
  pathColor,
  buildJourneyModel,
  filterModel,
  nodeByKey,
  nudgeNodePosition,
  pathThreadSwatchStyle,
  resolveNodeCollision,
  type AtlasNode
} from "@/components/journey/journey-model";
import {
  JourneyGraphView,
  JourneyOutlineView,
  JourneyTimelineView,
  JourneyTreeView
} from "@/components/journey/journey-views";
import { ShellIcon, type ShellIconName } from "@/components/shell/icons";
import { useInspector } from "@/components/shell/inspector";
import { GalaxyPortal } from "@/components/galaxy/galaxy-portal";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import {
  saveJourneyReturnState,
  takeJourneyReturnState
} from "@/components/galaxy/session-state";
import { buildJourneyGalaxyOrigin } from "@/lib/galaxy/navigation";

type JourneyView = "spatial" | "graph" | "tree" | "timeline" | "outline" | "manage";
type Quality = "auto" | "high" | "low";

const VIEWS: Array<{ key: Exclude<JourneyView, "manage">; icon: ShellIconName; label: string; hint: string }> = [
  { key: "spatial", icon: "cube", label: "viewSpatial", hint: "viewSpatialHint" },
  { key: "graph", icon: "graph", label: "viewGraph", hint: "viewGraphHint" },
  { key: "tree", icon: "tree", label: "viewTree", hint: "viewTreeHint" },
  { key: "timeline", icon: "timeline", label: "viewTimeline", hint: "viewTimelineHint" },
  { key: "outline", icon: "outline", label: "viewOutline", hint: "viewOutlineHint" }
];

const STATUS_DOT: Record<JourneyNodeStatusValue, string> = {
  ACTIVE: "bg-accent",
  PLANNED: "bg-lapis",
  BLOCKED: "bg-danger",
  COMPLETED: "bg-success",
  ABANDONED: "bg-muted"
};

/**
 * Research Journey experience.
 *
 * Explore is a set of projections over one canonical snapshot. Manage is the
 * existing, fully functional path editor, kept intact rather than reimplemented
 * as a visual-only shell. Switching views never creates domain entities.
 */
export function JourneyExperience({ initialSnapshot }: { initialSnapshot: JourneySnapshotDto }) {
  const t = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const locale = useLocale();
  const { openInspector } = useInspector();

  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [view, setView] = useState<JourneyView>("spatial");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<JourneyNodeStatusValue | null>(null);
  const [typeFilter, setTypeFilter] = useState<JourneyEntityTypeValue | null>(null);
  const [showArchivedPaths, setShowArchivedPaths] = useState(false);
  const [visiblePaths, setVisiblePaths] = useState<Set<string>>(
    () =>
      new Set(
        initialSnapshot.paths
          .filter((path) => path.archivedAt === null)
          .map((path) => path.id)
      )
  );
  const [resetSignal, setResetSignal] = useState(0);
  const [quality, setQuality] = useState<Quality>("auto");
  const [focusedPathId, setFocusedPathId] = useState<string | null>(null);
  const [hoveredPathId, setHoveredPathId] = useState<string | null>(null);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<{
    mode: "home" | "top" | "angled";
    tick: number;
  } | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mobilePathsOpen, setMobilePathsOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [previewPositions, setPreviewPositions] = useState<
    Map<string, { x: number; z: number }>
  >(new Map());
  const [layoutStatus, setLayoutStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [layoutHistory, setLayoutHistory] = useState<JourneyLayoutPositionDto[][]>([]);
  const [layoutFuture, setLayoutFuture] = useState<JourneyLayoutPositionDto[][]>([]);
  const [detailTab, setDetailTab] = useState<"details" | "report">("details");
  const [layoutScope, setLayoutScope] = useState<"shared" | "personal">(
    initialSnapshot.layout.scope
  );
  const initialDeepLink = useRef(false);
  const snapshotRequestSeq = useRef(0);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const model = useMemo(
    () =>
      buildJourneyModel(snapshot, {
        visiblePathIds: visiblePaths,
        positionOverrides: previewPositions
      }),
    [snapshot, visiblePaths, previewPositions]
  );

  const filtered = useMemo(
    () => filterModel(model, { query, status: statusFilter, type: typeFilter }),
    [model, query, statusFilter, typeFilter]
  );

  const selectedNode = useMemo(
    () => nodeByKey(filtered, selectedKey) ?? nodeByKey(model, selectedKey),
    [filtered, model, selectedKey]
  );

  // Restore the previous Journey view/selection/filters after returning from
  // the Galaxy environment. Layout positions themselves are server-persisted.
  const journeyRestoredRef = useRef(false);
  useEffect(() => {
    if (journeyRestoredRef.current) return;
    journeyRestoredRef.current = true;
    const saved = takeJourneyReturnState(snapshot.workspaceId);
    if (!saved) return;
    const validViews: JourneyView[] = ["spatial", "graph", "tree", "timeline", "outline", "manage"];
    if (saved.view && validViews.includes(saved.view as JourneyView)) {
      setView(saved.view as JourneyView);
    }
    setSelectedKey(saved.selectedKey ?? null);
    setDetailOpen(Boolean(saved.selectedKey));
    if (typeof saved.query === "string") setQuery(saved.query);
    setStatusFilter((saved.statusFilter ?? null) as JourneyNodeStatusValue | null);
    setTypeFilter((saved.typeFilter ?? null) as JourneyEntityTypeValue | null);
    if (Array.isArray(saved.visiblePaths)) {
      setVisiblePaths(new Set(saved.visiblePaths));
    }
    if (typeof saved.showArchivedPaths === "boolean") {
      setShowArchivedPaths(saved.showArchivedPaths);
    }
    setFocusedPathId(saved.focusedPathId ?? null);
  }, [snapshot.workspaceId]);

  const handleGalaxyEnter = useCallback(() => {
    saveJourneyReturnState(snapshot.workspaceId, {
      view,
      selectedKey,
      query,
      statusFilter,
      typeFilter,
      visiblePaths: [...visiblePaths],
      showArchivedPaths,
      focusedPathId,
      layoutScope
    });
  }, [
    snapshot.workspaceId,
    view,
    selectedKey,
    query,
    statusFilter,
    typeFilter,
    visiblePaths,
    showArchivedPaths,
    focusedPathId,
    layoutScope
  ]);

  const requestSnapshot = useCallback(
    async (journeyId: string | null, scope: "shared" | "personal") => {
      const params = new URLSearchParams({ includeArchived: "true" });
      if (journeyId) params.set("journeyId", journeyId);
      params.set("layout", scope);
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey?${params.toString()}`,
        { headers: { accept: "application/json" } }
      );
      if (!response.ok) throw new Error("journey refresh failed");
      return (await response.json()) as JourneySnapshotDto;
    },
    [snapshot.workspaceId]
  );

  const refresh = useCallback(async () => {
    const seq = ++snapshotRequestSeq.current;
    try {
      setLoadError(null);
      const next = await requestSnapshot(snapshot.journey?.id ?? null, layoutScope);
      if (seq !== snapshotRequestSeq.current) return;
      setSnapshot(next);
      setPreviewPositions(new Map());
      setVisiblePaths((current) => {
        const existing = new Set(next.paths.map((path) => path.id));
        const kept = [...current].filter((id) => existing.has(id));
        if (kept.length > 0) return new Set(kept);
        return new Set(
          next.paths.filter((path) => path.archivedAt === null).map((path) => path.id)
        );
      });
    } catch {
      setLoadError(t("loadError"));
    }
  }, [layoutScope, requestSnapshot, snapshot.journey?.id, t]);

  const updateUrl = useCallback(
    (journeyId: string | null, scope: "shared" | "personal", clearSelection: boolean) => {
      const params = new URLSearchParams(window.location.search);
      if (journeyId) params.set("journeyId", journeyId);
      else params.delete("journeyId");
      if (scope === "personal") params.set("layout", "personal");
      else params.delete("layout");
      if (clearSelection) {
        params.delete("entityType");
        params.delete("entityId");
        params.delete("path");
        params.delete("node");
      }
      const qs = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}`
      );
    },
    []
  );

  const switchJourney = useCallback(
    async (journeyId: string) => {
      if (journeyId === snapshot.journey?.id) {
        setSelectorOpen(false);
        return;
      }
      setLoadError(null);
      setLayoutError(null);
      try {
        const next = await requestSnapshot(journeyId, layoutScope);
        setSnapshot(next);
        setVisiblePaths(
          new Set(
            next.paths.filter((path) => path.archivedAt === null).map((path) => path.id)
          )
        );
        setSelectedKey(null);
        setDetailOpen(false);
        setFocusedPathId(null);
        setPreviewPositions(new Map());
        setLayoutHistory([]);
        setLayoutFuture([]);
        setLayoutStatus("idle");
        setDetailTab("details");
        setSelectorOpen(false);
        updateUrl(journeyId, layoutScope, true);
      } catch {
        setLoadError(t("loadError"));
      }
    },
    [layoutScope, requestSnapshot, snapshot.journey?.id, t, updateUrl]
  );

  const createJourney = useCallback(
    async (name: string, description: string) => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, description: description.trim() || null })
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { journey?: JourneyDto; error?: string }
        | null;
      if (!response.ok || !payload?.journey) {
        throw new Error(payload?.error ?? t("journeyCreateError"));
      }
      await switchJourney(payload.journey.id);
      return payload.journey;
    },
    [snapshot.workspaceId, switchJourney, t]
  );

  const updateJourney = useCallback(
    async (
      journeyId: string,
      input: { name?: string; description?: string | null; archived?: boolean }
    ): Promise<JourneyDto> => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys/${encodeURIComponent(journeyId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input)
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { journey?: JourneyDto; error?: string }
        | null;
      if (!response.ok || !payload?.journey) {
        throw new Error(payload?.error ?? t("journeyUpdateError"));
      }
      const updated = payload.journey;
      setSnapshot((current) => ({
        ...current,
        journey: current.journey?.id === updated.id ? updated : current.journey,
        journeys: current.journeys.map((row) => (row.id === updated.id ? updated : row))
      }));
      return updated;
    },
    [snapshot.workspaceId, t]
  );

  const changeLayoutScope = useCallback(
    async (scope: "shared" | "personal") => {
      if (scope === layoutScope) return;
      setLayoutError(null);
      try {
        const next = await requestSnapshot(snapshot.journey?.id ?? null, scope);
        setSnapshot(next);
        setLayoutScope(next.layout.scope);
        setPreviewPositions(new Map());
        setLayoutStatus("idle");
        updateUrl(next.journey?.id ?? null, next.layout.scope, true);
      } catch {
        setLayoutError(t("layoutSaveError"));
        setLayoutStatus("error");
      }
    },
    [layoutScope, requestSnapshot, snapshot.journey?.id, t, updateUrl]
  );

  // Deep link: ?entityType=…&entityId=… resolves to a canonical resource once.
  useEffect(() => {
    if (initialDeepLink.current) return;
    initialDeepLink.current = true;
    const params = new URLSearchParams(window.location.search);
    const type = params.get("entityType");
    const id = params.get("entityId");
    if (!type || !id) return;
    const match = model.nodes.find(
      (node) => node.entityType === type && node.entityId === id
    );
    if (match) {
      setSelectedKey(match.key);
      setDetailOpen(true);
    }
  }, [model.nodes]);

  // Keep the selection shareable while exploring.
  useEffect(() => {
    if (view === "manage") return;
    const node = model.nodes.find((candidate) => candidate.key === selectedKey);
    const params = new URLSearchParams(window.location.search);
    if (!node) return;
    params.set("entityType", node.entityType);
    params.set("entityId", node.entityId);
    const queryString = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${queryString ? `?${queryString}` : ""}`
    );
  }, [model.nodes, selectedKey, view]);

  const select = useCallback((key: string | null) => {
    setSelectedKey(key);
    setDetailOpen(Boolean(key));
  }, []);

  const focusPath = useCallback((pathId: string | null) => {
    setFocusedPathId(pathId);
    setHoveredPathId(null);
    setSelectorOpen(false);
    if (pathId) {
      setVisiblePaths((current) => {
        if (current.has(pathId)) return current;
        const next = new Set(current);
        next.add(pathId);
        return next;
      });
    } else {
      // Clearing path focus returns to the establishing overview smoothly.
      setCameraCommand((current) => ({ mode: "home", tick: (current?.tick ?? 0) + 1 }));
    }
  }, []);

  useEffect(() => {
    if (focusedPathId && !visiblePaths.has(focusedPathId)) {
      setFocusedPathId(null);
    }
  }, [focusedPathId, visiblePaths]);

  const issueCamera = useCallback((mode: "home" | "top" | "angled") => {
    setCameraCommand((current) => ({ mode, tick: (current?.tick ?? 0) + 1 }));
  }, []);

  const clearSelectionAndReturnHome = useCallback(() => {
    setSelectedKey(null);
    setDetailOpen(false);
    setCameraCommand((current) => ({ mode: "home", tick: (current?.tick ?? 0) + 1 }));
  }, []);

  // Escape unwinds the most local layer first and never leaves the user
  // stranded away from the overview. Focus inside text fields is respected
  // unless a selector/search surface itself is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape") {
        if (selectorOpen) {
          setSelectorOpen(false);
          return;
        }
        if (mobilePathsOpen) {
          setMobilePathsOpen(false);
          return;
        }
        if (selectedKey || detailOpen) {
          clearSelectionAndReturnHome();
          return;
        }
        if (focusedPathId) {
          setFocusedPathId(null);
          setCameraCommand((current) => ({ mode: "home", tick: (current?.tick ?? 0) + 1 }));
        }
        return;
      }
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
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelectionAndReturnHome, detailOpen, focusedPathId, mobilePathsOpen, selectedKey, selectorOpen]);

  const openSelection = useCallback(() => {
    if (!selectedNode) return;
    if (selectedNode.entityType === "TOPIC") return;
    openInspector(selectedNode.entityType, selectedNode.entityId);
  }, [openInspector, selectedNode]);

  const loadMore = useCallback(async () => {
    const pending = snapshot.paths.filter(
      (path) => path.hasMoreNodes && visiblePaths.has(path.id)
    );
    if (pending.length === 0) return;
    const seq = ++snapshotRequestSeq.current;
    setLoadingMore(true);
    setLoadError(null);
    try {
      const pages = await Promise.all(
        pending.map(async (path) => {
          const params = new URLSearchParams({
            limit: "200",
            ...(path.nextNodeCursor ? { cursor: path.nextNodeCursor } : {})
          });
          const response = await fetch(
            `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(path.id)}/nodes?${params.toString()}`,
            { headers: { accept: "application/json" } }
          );
          if (!response.ok) throw new Error("load more failed");
          return (await response.json()) as { path: JourneySnapshotDto["paths"][number] };
        })
      );
      if (seq !== snapshotRequestSeq.current) return;
      setSnapshot((current) => ({
        ...current,
        paths: current.paths.map((path) => {
          const page = pages.find((item) => item.path.id === path.id)?.path;
          if (!page) return path;
          const seen = new Set(path.nodes.map((node) => node.id));
          return {
            ...path,
            ...page,
            nodes: [...path.nodes, ...page.nodes.filter((node) => !seen.has(node.id))]
          };
        })
      }));
    } catch {
      setLoadError(t("loadError"));
    } finally {
      setLoadingMore(false);
    }
  }, [snapshot.paths, snapshot.workspaceId, t, visiblePaths]);


  const handleNodeMove = useCallback((key: string, x: number, z: number) => {
    setLayoutStatus("idle");
    setLayoutError(null);
    setPreviewPositions((current) => {
      const existing = current.get(key);
      if (existing && Math.abs(existing.x - x) < 0.005 && Math.abs(existing.z - z) < 0.005) {
        return current;
      }
      const next = new Map(current);
      next.set(key, { x, z });
      return next;
    });
  }, []);

  const handleNodeMoveCancel = useCallback(() => {
    setPreviewPositions(new Map());
    setLayoutStatus("idle");
  }, []);

  const putLayout = useCallback(
    async (
      positions: Array<{
        entityType: AtlasNode["entityType"];
        entityId: string;
        x: number;
        z: number;
        expectedVersion?: number | null;
      }>
    ) => {
      if (!snapshot.journey) throw new Error(t("layoutSaveError"));
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys/${encodeURIComponent(snapshot.journey.id)}/layout`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scope: layoutScope, positions })
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { layout?: JourneySnapshotDto["layout"]; error?: string }
        | null;
      if (!response.ok || !payload?.layout) {
        throw new Error(payload?.error ?? t("layoutSaveError"));
      }
      return payload.layout;
    },
    [layoutScope, snapshot.journey, snapshot.workspaceId, t]
  );

  const commitNodeMove = useCallback(
    async (key: string, x: number, z: number) => {
      if (!snapshot.journey || !snapshot.workspaceWritable) return;
      const node = model.nodes.find((candidate) => candidate.key === key);
      if (!node) return;
      const points = model.nodes.map((candidate) => ({
        key: candidate.key,
        x: candidate.key === key ? x : candidate.position.x,
        z: candidate.key === key ? z : candidate.position.z
      }));
      const resolved = resolveNodeCollision(points, key);
      const previousLayout = snapshot.layout.positions;
      setPreviewPositions((current) => new Map(current).set(key, resolved));
      setLayoutStatus("saving");
      setLayoutError(null);
      try {
        const layout = await putLayout([
          {
            entityType: node.entityType,
            entityId: node.entityId,
            x: resolved.x,
            z: resolved.z,
            expectedVersion: node.layoutVersion ?? 0
          }
        ]);
        setSnapshot((current) => ({ ...current, layout }));
        setPreviewPositions((current) => {
          const next = new Map(current);
          next.delete(key);
          return next;
        });
        setLayoutHistory((current) => [...current.slice(-19), previousLayout]);
        setLayoutFuture([]);
        setLayoutStatus("saved");
      } catch (error) {
        setPreviewPositions((current) => {
          const next = new Map(current);
          next.delete(key);
          return next;
        });
        setLayoutStatus("error");
        setLayoutError(error instanceof Error ? error.message : t("layoutSaveError"));
      }
    },
    [model.nodes, putLayout, snapshot.journey, snapshot.layout.positions, snapshot.workspaceWritable, t]
  );

  const nudgeSelected = useCallback(
    (key: string, dx: number, dz: number) => {
      const next = nudgeNodePosition(model.nodes, key, dx, dz);
      setPreviewPositions((current) => new Map(current).set(key, next));
      void commitNodeMove(key, next.x, next.z);
    },
    [commitNodeMove, model.nodes]
  );

  const applyLayoutSnapshot = useCallback(
    async (positions: JourneyLayoutPositionDto[]) => {
      if (!snapshot.journey) return false;
      setLayoutStatus("saving");
      setLayoutError(null);
      setPreviewPositions(new Map());
      try {
        const base = `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys/${encodeURIComponent(snapshot.journey.id)}/layout?scope=${layoutScope}`;
        const cleared = await fetch(base, { method: "DELETE" });
        const clearedPayload = (await cleared.json().catch(() => null)) as
          | { layout?: JourneySnapshotDto["layout"]; error?: string }
          | null;
        if (!cleared.ok) throw new Error(clearedPayload?.error ?? t("layoutSaveError"));
        let layout = clearedPayload?.layout ?? { scope: layoutScope, positions: [] };
        if (positions.length > 0) {
          layout = await putLayout(
            positions.map((position) => ({
              entityType: position.entityType,
              entityId: position.entityId,
              x: position.x,
              z: position.z,
              expectedVersion: 0
            }))
          );
        }
        setSnapshot((current) => ({ ...current, layout }));
        setLayoutStatus("saved");
        return true;
      } catch (error) {
        setLayoutStatus("error");
        setLayoutError(error instanceof Error ? error.message : t("layoutSaveError"));
        return false;
      }
    },
    [layoutScope, putLayout, snapshot.journey, snapshot.workspaceId, t]
  );

  const undoLayout = useCallback(async () => {
    const target = layoutHistory.at(-1);
    if (!target || layoutStatus === "saving") return;
    const current = snapshot.layout.positions;
    const ok = await applyLayoutSnapshot(target);
    if (ok) {
      setLayoutHistory((history) => history.slice(0, -1));
      setLayoutFuture((future) => [current, ...future].slice(0, 20));
    }
  }, [applyLayoutSnapshot, layoutHistory, layoutStatus, snapshot.layout.positions]);

  const redoLayout = useCallback(async () => {
    const target = layoutFuture[0];
    if (!target || layoutStatus === "saving") return;
    const current = snapshot.layout.positions;
    const ok = await applyLayoutSnapshot(target);
    if (ok) {
      setLayoutFuture((future) => future.slice(1));
      setLayoutHistory((history) => [...history.slice(-19), current]);
    }
  }, [applyLayoutSnapshot, layoutFuture, layoutStatus, snapshot.layout.positions]);

  const resetLayout = useCallback(async () => {
    if (!snapshot.journey || !snapshot.workspaceWritable) return;
    const previous = snapshot.layout.positions;
    setLayoutStatus("saving");
    setLayoutError(null);
    setPreviewPositions(new Map());
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys/${encodeURIComponent(snapshot.journey.id)}/layout?scope=${layoutScope}`,
        { method: "DELETE" }
      );
      const payload = (await response.json().catch(() => null)) as
        | { layout?: JourneySnapshotDto["layout"]; error?: string }
        | null;
      if (!response.ok || !payload?.layout) {
        throw new Error(payload?.error ?? t("layoutSaveError"));
      }
      setSnapshot((current) => ({ ...current, layout: payload.layout! }));
      if (previous.length > 0) {
        setLayoutHistory((history) => [...history.slice(-19), previous]);
        setLayoutFuture([]);
      }
      setLayoutStatus("saved");
    } catch (error) {
      setLayoutStatus("error");
      setLayoutError(error instanceof Error ? error.message : t("layoutSaveError"));
    }
  }, [layoutScope, snapshot.journey, snapshot.layout.positions, snapshot.workspaceId, snapshot.workspaceWritable, t]);

  const resetNodePosition = useCallback(
    async (key: string) => {
      if (!snapshot.journey || !snapshot.workspaceWritable) return;
      const node = model.nodes.find((candidate) => candidate.key === key);
      if (!node) return;
      const previous = snapshot.layout.positions;
      setLayoutStatus("saving");
      setLayoutError(null);
      setPreviewPositions((current) => {
        const next = new Map(current);
        next.delete(key);
        return next;
      });
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journeys/${encodeURIComponent(snapshot.journey.id)}/layout?scope=${layoutScope}&entityType=${encodeURIComponent(node.entityType)}&entityId=${encodeURIComponent(node.entityId)}`,
          { method: "DELETE" }
        );
        const payload = (await response.json().catch(() => null)) as
          | { layout?: JourneySnapshotDto["layout"]; error?: string }
          | null;
        if (!response.ok || !payload?.layout) {
          throw new Error(payload?.error ?? t("layoutSaveError"));
        }
        setSnapshot((current) => ({ ...current, layout: payload.layout! }));
        setLayoutHistory((history) => [...history.slice(-19), previous]);
        setLayoutFuture([]);
        setLayoutStatus("saved");
      } catch (error) {
        setLayoutStatus("error");
        setLayoutError(error instanceof Error ? error.message : t("layoutSaveError"));
      }
    },
    [layoutScope, model.nodes, snapshot.journey, snapshot.layout.positions, snapshot.workspaceId, snapshot.workspaceWritable, t]
  );

  const togglePath = useCallback((pathId: string) => {
    setVisiblePaths((current) => {
      const next = new Set(current);
      if (next.has(pathId)) next.delete(pathId);
      else next.add(pathId);
      return next;
    });
  }, []);

  const switchView = useCallback(
    (next: JourneyView) => {
      setView(next);
      setHoveredPathId(null);
      setMobilePathsOpen(false);
      if (next === "manage") {
        setDetailOpen(false);
      } else if (view === "manage") {
        void refresh();
      }
    },
    [refresh, view]
  );

  const availablePaths = snapshot.paths.filter(
    (path) => showArchivedPaths || path.archivedAt === null
  );
  const allActiveVisible =
    snapshot.paths
      .filter((path) => path.archivedAt === null)
      .every((path) => visiblePaths.has(path.id)) &&
    snapshot.paths.filter((path) => path.archivedAt === null).length === visiblePaths.size;

  return (
    <div className="rf-journey-shell flex h-[calc(100vh-4rem)] min-h-[620px] flex-col" data-testid="journey-experience">
      <header className="rf-journey-header relative z-40 shrink-0 border-b border-border/60 backdrop-blur">
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 lg:px-5">
          <div className="min-w-0">
            <p className="rf-journey-eyebrow text-[10px] font-semibold uppercase tracking-[0.2em]">
              {t("title")}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h1 className="rf-journey-title text-xl font-semibold tracking-tight text-ink">{t("title")}</h1>
              <JourneyScopeSelector
                canManage={snapshot.workspaceWritable}
                currentJourneyId={snapshot.journey?.id ?? null}
                focusedPathId={focusedPathId}
                journeys={snapshot.journeys}
                onClose={() => setSelectorOpen(false)}
                onCreateJourney={createJourney}
                onFocus={focusPath}
                onManage={() => {
                  setSelectorOpen(false);
                  switchView("manage");
                }}
                onSwitchJourney={(journeyId) => void switchJourney(journeyId)}
                onUpdateJourney={updateJourney}
                onToggle={() => setSelectorOpen((value) => !value)}
                open={selectorOpen}
                paths={snapshot.paths}
              />
            </div>
            <p className="mt-1 hidden max-w-2xl text-xs leading-relaxed text-muted sm:block">
              {t("subtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Stat label={t("statsResources")} value={filtered.stats.resources} />
            <Stat label={t("statsPaths")} value={filtered.stats.paths} />
            <Stat label={t("statsShared")} value={filtered.stats.shared} />
            <Stat label={t("statsCompleted")} value={filtered.stats.completed} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 px-3 pb-2 lg:px-4">
          <div aria-label={t("title")} className="rf-journey-tabs flex flex-wrap items-center gap-1" role="tablist">
            {VIEWS.map((item) => (
              <button
                aria-selected={view === item.key}
                className={`rf-journey-tab rf-journey-tap inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  view === item.key
                    ? "bg-accent/10 text-accent ring-1 ring-inset ring-accent/25"
                    : "text-muted hover:bg-raised hover:text-ink"
                }`}
                key={item.key}
                onClick={() => switchView(item.key)}
                role="tab"
                title={t(item.hint)}
                type="button"
              >
                <ShellIcon name={item.icon} size={15} />
                {t(item.label)}
              </button>
            ))}
          </div>
          <span className="mx-1 h-5 w-px shrink-0 bg-border/70" />
          <button
            aria-pressed={view === "manage"}
            className={`rf-journey-tap inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              view === "manage"
                ? "bg-lapis/15 text-lapis"
                : "text-muted hover:bg-raised hover:text-ink"
            }`}
            data-testid="journey-manage"
            onClick={() => switchView("manage")}
            title={t("manageHint")}
            type="button"
          >
            <ShellIcon name="layers" size={15} />
            {t("manage")}
          </button>
          <Link
            className="rf-journey-tap inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-raised hover:text-ink"
            href={`/w/${encodeURIComponent(snapshot.workspaceId)}/journey/art-direction`}
            title={t("studioHint")}
          >
            <ShellIcon name="spark" size={15} />
            {t("studio")}
          </Link>

          <div className="ms-auto flex flex-wrap items-center gap-1.5">
            {view !== "manage" ? (
              <>
                <div className="relative hidden lg:block">
                  <ShellIcon
                    className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted"
                    name="search"
                    size={14}
                  />
                  <input
                    aria-label={t("searchPlaceholder")}
                    className="h-8 w-44 rounded-md border border-border/70 bg-surface/70 ps-7 pe-2 text-xs text-ink placeholder:text-muted focus:border-accent/50 lg:w-56"
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("searchPlaceholder")}
                    value={query}
                  />
                </div>
                <button
                  aria-label={t("toggleFilters")}
                  className="rf-journey-tap inline-flex h-8 items-center gap-1 rounded-md border border-border/70 px-2 text-xs text-muted hover:text-ink lg:hidden"
                  onClick={() => setMobilePathsOpen((value) => !value)}
                  type="button"
                >
                  <ShellIcon name="filter" size={14} />
                  {t("toggleFilters")}
                </button>
                <label className="hidden items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-[11px] text-muted xl:flex">
                  <span className="sr-only">{t("qualityAuto")}</span>
                  <select
                    className="bg-transparent text-[11px] text-muted outline-none"
                    onChange={(event) => setQuality(event.target.value as Quality)}
                    value={quality}
                  >
                    <option value="auto">{t("qualityAuto")}</option>
                    <option value="high">{t("qualityHigh")}</option>
                    <option value="low">{t("qualityLow")}</option>
                  </select>
                </label>
                {view === "spatial" ? (
                  <button
                    className="rf-journey-tap inline-flex h-8 items-center gap-1 rounded-md border border-border/70 px-2 text-[11px] text-muted transition-colors hover:text-ink"
                    onClick={() => {
                      setResetSignal((value) => value + 1);
                      issueCamera("home");
                    }}
                    type="button"
                  >
                    <ShellIcon name="cube" size={14} />
                    {t("resetView")}
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </header>

      {loadError ? (
        <div className="flex items-center justify-between gap-3 border-b border-danger-border bg-danger-surface px-4 py-2 text-xs text-danger">
          <span>{loadError}</span>
          <button className="font-medium underline" onClick={() => void refresh()} type="button">
            {t("retry")}
          </button>
        </div>
      ) : null}

      {view === "manage" ? (
        <div className="rf-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6">
          <div className="mx-auto max-w-[1400px]">
            <JourneyWorkstation initialSnapshot={snapshot} />
          </div>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1">
          <aside
            className={`rf-journey-rail ${
              mobilePathsOpen
                ? "absolute inset-y-0 start-0 z-30 flex w-[280px] flex-col border-e border-border/70 bg-canvas/98 shadow-overlay"
                : "hidden"
            } lg:relative lg:flex lg:w-[252px] lg:flex-col lg:shrink-0 lg:border-e lg:border-border/60`}
          >
            <PathRail
              allActiveVisible={allActiveVisible}
              availablePaths={availablePaths}
              focusedPathId={focusedPathId}
              model={model}
              onFocusPath={focusPath}
              onHoverPath={setHoveredPathId}
              onCloseMobile={() => setMobilePathsOpen(false)}
              onSelectAll={() =>
                setVisiblePaths(
                  new Set(
                    snapshot.paths
                      .filter((path) => path.archivedAt === null)
                      .map((path) => path.id)
                  )
                )
              }
              loadingMore={loadingMore}
              onLoadMore={() => void loadMore()}
              onToggleArchived={() => setShowArchivedPaths((value) => !value)}
              onTogglePath={togglePath}
              showArchived={showArchivedPaths}
              visiblePaths={visiblePaths}
            />
          </aside>

          <section className="rf-journey-stage-panel relative min-w-0 flex-1">
            {view === "spatial" ? (
              <div className="rf-journey-atlas absolute inset-0" data-testid="journey-atlas">
                <JourneyAtlas
                  ariaLabel={t("interactAria")}
                  artDirection={JOURNEY_ART_DIRECTION}
                  cameraCommand={cameraCommand}
                  dragHandleLabel={t("dragHandle")}
                  dragHandleShortLabel={t("dragShort")}
                  edges={filtered.edges}
                  environmentNodes={model.nodes}
                  fallback={t("webglUnavailable")}
                  fallbackHint={t("fallbackHint")}
                  fallbackTitle={t("fallbackTitle")}
                  focusedPathId={focusedPathId}
                  hoveredPathId={hoveredPathId}
                  layoutEditable={snapshot.workspaceWritable}
                  nodes={filtered.nodes}
                  onFocusPath={(pathId) =>
                    focusPath(pathId && focusedPathId === pathId ? null : pathId)
                  }
                  onHoverPath={setHoveredPathId}
                  onNodeMove={handleNodeMove}
                  onNodeMoveCancel={handleNodeMoveCancel}
                  onNodeMoveEnd={(key, x, z) => void commitNodeMove(key, x, z)}
                  onNodeNudge={(key, dx, dz) => nudgeSelected(key, dx, dz)}
                  onSelect={(key) => {
                    setLayoutError(null);
                    select(key);
                  }}
                  quality={quality}
                  reducedMotion={reducedMotion}
                  regionLabels={{
                    TOPIC: tType("TOPIC"),
                    PAPER: tType("PAPER"),
                    FINDING: tType("FINDING"),
                    REPORT: tType("REPORT"),
                    TASK: tType("TASK"),
                    WEBSITE: tType("WEBSITE")
                  }}
                  resetSignal={resetSignal}
                  selectedKey={selectedKey}
                  statusLabels={{
                    ACTIVE: tStatus("ACTIVE"),
                    PLANNED: tStatus("PLANNED"),
                    BLOCKED: tStatus("BLOCKED"),
                    COMPLETED: tStatus("COMPLETED"),
                    ABANDONED: tStatus("ABANDONED")
                  }}
                />
                {layoutStatus !== "idle" || layoutError ? (
                  <div
                    className={`absolute start-3 top-14 z-30 flex max-w-[260px] items-center gap-2 rounded-md border px-2.5 py-1.5 text-[10px] shadow-overlay backdrop-blur ${
                      layoutStatus === "error"
                        ? "border-danger-border bg-danger-surface/90 text-danger"
                        : "border-accent/35 bg-canvas/88 text-accent"
                    }`}
                    data-testid="layout-status"
                    role="status"
                  >
                    <span>
                      {layoutStatus === "saving"
                        ? t("layoutSaving")
                        : layoutStatus === "saved"
                          ? t("layoutSaved")
                          : layoutStatus === "error"
                            ? (layoutError ?? t("layoutSaveError"))
                            : ""}
                    </span>
                    {layoutStatus === "error" ? (
                      <button
                        className="underline"
                        onClick={() => {
                          setLayoutStatus("idle");
                          setLayoutError(null);
                        }}
                        type="button"
                      >
                        {t("close")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <div className="pointer-events-none absolute inset-0 z-[5] rf-journey-vignette" />
                <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-20 bg-gradient-to-b from-canvas/70 to-transparent" />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-24 bg-gradient-to-t from-canvas/78 to-transparent" />
                <div className="rf-journey-controls absolute start-3 top-3 z-20 flex items-center gap-1 rounded-lg border border-border/60 p-1 shadow-overlay backdrop-blur" data-testid="camera-controls" role="group" aria-label={t("cameraHint")}>
                  <CameraPresetButton
                    active={cameraCommand?.mode === "top"}
                    label={t("cameraTop")}
                    mode="top"
                    onSelect={issueCamera}
                  />
                  <CameraPresetButton
                    active={cameraCommand?.mode === "angled"}
                    label={t("cameraAngle")}
                    mode="angled"
                    onSelect={issueCamera}
                  />
                  <CameraPresetButton
                    active={cameraCommand?.mode === "home"}
                    label={t("cameraReset")}
                    mode="home"
                    onSelect={issueCamera}
                  />
                </div>
                {snapshot.journey ? (
                  <div
                    aria-label={t("positionHeading")}
                    className="rf-journey-controls rf-journey-tap absolute bottom-3 start-3 z-20 flex items-center gap-1 rounded-lg border border-border/60 p-1 shadow-overlay backdrop-blur"
                    data-testid="layout-toolbar"
                    role="group"
                  >
                    <label className="flex items-center gap-1 rounded-md border border-border/60 px-1.5 py-1 text-[10px] text-muted">
                      <span className="sr-only">{t("layoutScopeLabel")}</span>
                      <select
                        aria-label={t("layoutScopeLabel")}
                        className="h-6 bg-transparent text-[10px] text-muted outline-none"
                        data-testid="layout-scope"
                        onChange={(event) =>
                          void changeLayoutScope(
                            event.target.value === "personal" ? "personal" : "shared"
                          )
                        }
                        value={layoutScope}
                      >
                        <option value="shared">{t("layoutShared")}</option>
                        <option value="personal">{t("layoutPersonal")}</option>
                      </select>
                    </label>
                    <button
                      aria-label={t("layoutUndo")}
                      className="rf-journey-tap inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised/70 hover:text-ink disabled:opacity-40"
                      data-testid="layout-undo"
                      disabled={layoutHistory.length === 0 || layoutStatus === "saving"}
                      onClick={() => void undoLayout()}
                      title={t("layoutUndo")}
                      type="button"
                    >
                      ↶
                    </button>
                    <button
                      aria-label={t("layoutRedo")}
                      className="rf-journey-tap inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised/70 hover:text-ink disabled:opacity-40"
                      data-testid="layout-redo"
                      disabled={layoutFuture.length === 0 || layoutStatus === "saving"}
                      onClick={() => void redoLayout()}
                      title={t("layoutRedo")}
                      type="button"
                    >
                      ↷
                    </button>
                    <span className="h-4 w-px bg-border/70" />
                    <button
                      className="rf-journey-tap inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[10px] text-muted transition-colors hover:bg-raised/70 hover:text-ink disabled:opacity-40"
                      data-testid="layout-reset"
                      disabled={
                        !snapshot.workspaceWritable ||
                        snapshot.layout.positions.length === 0 ||
                        layoutStatus === "saving"
                      }
                      onClick={() => void resetLayout()}
                      title={t("layoutResetHint")}
                      type="button"
                    >
                      {t("layoutReset")}
                    </button>
                  </div>
                ) : null}
                {layoutStatus === "idle" && !layoutError ? (
                  <div className="rf-journey-hint pointer-events-none absolute start-3 top-14 z-10 hidden max-w-[260px] rounded-md border border-border/60 px-2.5 py-2 text-[10px] leading-relaxed text-muted backdrop-blur xl:block">
                    <p>{t("atlasNote")}</p>
                    <p className="mt-1 text-muted/80">{t("interactionHint")}</p>
                    {snapshot.workspaceWritable ? (
                      <p className="mt-1 text-muted/80">{t("layoutHint")}</p>
                    ) : null}
                    {focusedPathId ? (
                      <p className="mt-1 text-accent/90">{t("selectorFocusedHint")}</p>
                    ) : null}
                    {reducedMotion ? (
                      <p className="mt-1 text-accent/85">{t("reducedMotion")}</p>
                    ) : null}
                  </div>
                ) : null}
                <Legend />
                {model.nodes.length === 0 ? (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
                    <div className="rf-journey-empty-card pointer-events-auto max-w-sm rounded-xl border border-border/70 p-4 text-center shadow-overlay backdrop-blur">
                      <p className="text-sm font-semibold text-ink">
                        {snapshot.paths.length === 0 ? t("noPaths") : t("emptyJourney")}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                        {snapshot.workspaceWritable ? (
                          <button
                            className="rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-contrast hover:opacity-90"
                            data-testid="journey-empty-manage"
                            onClick={() => switchView("manage")}
                            type="button"
                          >
                            {t("manage")}
                          </button>
                        ) : null}
                        {snapshot.paths.length > 0 && visiblePaths.size === 0 ? (
                          <button
                            className="rounded-md border border-border/70 px-3 py-1.5 text-xs text-muted hover:text-ink"
                            onClick={() =>
                              setVisiblePaths(
                                new Set(
                                  snapshot.paths
                                    .filter((path) => path.archivedAt === null)
                                    .map((path) => path.id)
                                )
                              )
                            }
                            type="button"
                          >
                            {t("allPaths")}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
                <PathScopePill
                  focusedPathId={focusedPathId}
                  hoveredPathId={hoveredPathId}
                  onClear={() => focusPath(null)}
                  paths={snapshot.paths}
                />
              </div>
            ) : null}
            {view === "graph" ? (
              <div className="absolute inset-0 p-3">
                <JourneyGraphView
                  model={filtered}
                  onSelect={select}
                  selectedKey={selectedKey}
                />
              </div>
            ) : null}
            {view === "tree" ? (
              <div className="absolute inset-0 p-3">
                <JourneyTreeView
                  model={filtered}
                  onSelect={select}
                  selectedKey={selectedKey}
                />
              </div>
            ) : null}
            {view === "timeline" ? (
              <div className="absolute inset-0 p-3">
                <JourneyTimelineView
                  model={filtered}
                  onSelect={select}
                  selectedKey={selectedKey}
                />
              </div>
            ) : null}
            {view === "outline" ? (
              <div className="absolute inset-0 p-3">
                <JourneyOutlineView
                  model={filtered}
                  onSelect={select}
                  selectedKey={selectedKey}
                />
              </div>
            ) : null}
          </section>

          <aside className="rf-journey-inspector hidden w-[320px] shrink-0 overflow-y-auto border-s border-border/60 xl:block">
            <NodePanel
              canEditLayout={snapshot.workspaceWritable}
              currentUserId={snapshot.viewer.id}
              detailTab={detailTab}
              journeyId={snapshot.journey?.id ?? null}
              layoutScope={layoutScope}
              node={selectedNode}
              onGalaxyEnter={handleGalaxyEnter}
              onInspect={openSelection}
              onNudge={(dx, dz) => {
                if (selectedNode) nudgeSelected(selectedNode.key, dx, dz);
              }}
              onOpenReport={() => setDetailTab("report")}
              onResetPosition={() => {
                if (selectedNode) void resetNodePosition(selectedNode.key);
              }}
              onTabChange={setDetailTab}
              role={snapshot.viewer.role}
              tStatus={tStatus}
              tType={tType}
              workspaceId={snapshot.workspaceId}
            />
          </aside>

          {detailOpen && selectedNode ? (
            <div className="rf-journey-sheet absolute inset-x-3 bottom-3 z-40 max-h-[52%] overflow-y-auto rounded-lg border border-border/70 shadow-overlay backdrop-blur xl:hidden">
              <div className="flex justify-end px-2 pt-2">
                <button
                  aria-label={t("clearFocus")}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink"
                  onClick={clearSelectionAndReturnHome}
                  type="button"
                >
                  <ShellIcon name="close" size={15} />
                </button>
              </div>
              <NodePanel
                canEditLayout={snapshot.workspaceWritable}
                compact
                currentUserId={snapshot.viewer.id}
                detailTab={detailTab}
                journeyId={snapshot.journey?.id ?? null}
                layoutScope={layoutScope}
                node={selectedNode}
                onGalaxyEnter={handleGalaxyEnter}
                onInspect={openSelection}
                onNudge={(dx, dz) => nudgeSelected(selectedNode.key, dx, dz)}
                onOpenReport={() => setDetailTab("report")}
                onResetPosition={() => void resetNodePosition(selectedNode.key)}
                onTabChange={setDetailTab}
                role={snapshot.viewer.role}
                tStatus={tStatus}
                tType={tType}
                workspaceId={snapshot.workspaceId}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rf-journey-stat min-w-[74px] rounded-md border border-border/60 px-2.5 py-1.5">
      <p className="rf-tabular text-sm font-semibold text-ink">{value}</p>
      <p className="truncate text-[9px] uppercase tracking-[0.12em] text-muted">{label}</p>
    </div>
  );
}

function PathRail({
  model,
  availablePaths,
  focusedPathId,
  visiblePaths,
  onTogglePath,
  onFocusPath,
  onHoverPath,
  onSelectAll,
  allActiveVisible,
  showArchived,
  onToggleArchived,
  onCloseMobile,
  loadingMore,
  onLoadMore
}: {
  model: ReturnType<typeof buildJourneyModel>;
  availablePaths: JourneySnapshotDto["paths"];
  focusedPathId: string | null;
  visiblePaths: Set<string>;
  onTogglePath: (pathId: string) => void;
  onFocusPath: (pathId: string | null) => void;
  onHoverPath: (pathId: string | null) => void;
  onSelectAll: () => void;
  allActiveVisible: boolean;
  showArchived: boolean;
  onToggleArchived: () => void;
  onCloseMobile: () => void;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  const t = useTranslations("journeyAtlas");
  const resolvedTheme = useResolvedTheme();
  const locale = useLocale();

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            {t("paths")}
          </h2>
          <p className="mt-0.5 text-[10px] text-muted/80">
            {t("resources", { count: model.stats.resources })}
          </p>
        </div>
        <button
          aria-label={t("close")}
          className="rf-journey-tap inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink lg:hidden"
          onClick={onCloseMobile}
          type="button"
        >
          <ShellIcon name="close" size={15} />
        </button>
      </div>

      <div className="rf-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <button
          aria-pressed={allActiveVisible}
          className={`mb-3 flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-xs transition-colors ${
            allActiveVisible
              ? "border-accent/35 bg-accent/[0.06] text-ink"
              : "border-border/60 text-muted hover:bg-raised"
          }`}
          onClick={onSelectAll}
          type="button"
        >
          <span>{t("allPaths")}</span>
          <span className="rf-tabular text-[10px] text-muted">{model.stats.paths}</span>
        </button>

        <p className="mb-2 px-1 text-[10px] leading-relaxed text-muted/80">
          {t("pathsDescription")}
        </p>

        <ul className="space-y-1">
          {availablePaths.map((path) => {
            const checked = visiblePaths.has(path.id);
            const isFocused = focusedPathId === path.id;
            const activeCount = path.nodes.filter((node) => node.status === "ACTIVE").length;
            return (
              <li key={path.id}>
                <div
                  className={`rf-journey-path-card flex items-start gap-2 rounded-md border px-2.5 py-2 transition-colors ${
                    isFocused
                      ? "border-accent/55 bg-accent/[0.09]"
                      : checked
                        ? "border-border/70 bg-surface/50"
                        : "border-transparent opacity-60 hover:opacity-90"
                  }`}
                  data-focused={isFocused ? "true" : undefined}
                  data-path-id={path.id}
                  onMouseEnter={() => onHoverPath(checked ? path.id : null)}
                  onMouseLeave={() => onHoverPath(null)}
                  style={
                    isFocused
                      ? {
                          borderInlineStartColor: pathColor(path.colorKey, resolvedTheme),
                          backgroundColor: `${pathColor(path.colorKey, resolvedTheme)}1c`
                        }
                      : checked
                        ? { backgroundColor: `${pathColor(path.colorKey, resolvedTheme)}0b` }
                        : undefined
                  }
                >
                  <input
                    aria-label={t("pathToggle", { name: path.name })}
                    checked={checked}
                    className="mt-1 h-3 w-3 shrink-0 accent-accent"
                    onChange={() => onTogglePath(path.id)}
                    type="checkbox"
                  />
                  <button
                    aria-pressed={isFocused}
                    className="min-w-0 flex-1 rounded text-start outline-none transition-colors hover:text-accent focus-visible:ring-1 focus-visible:ring-accent/60"
                    onClick={() => onFocusPath(isFocused ? null : path.id)}
                    title={t("pathFocusHint")}
                    type="button"
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-5 shrink-0 rounded-full ring-1 ring-border/50"
                        style={pathThreadSwatchStyle(path.colorKey)}
                      />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">
                        {path.name}
                      </span>
                      {isFocused ? (
                        <span className="shrink-0 rounded bg-accent/15 px-1 text-[9px] font-medium text-accent">
                          {t("selectorFocused")}
                        </span>
                      ) : null}
                      {path.archivedAt ? (
                        <span className="shrink-0 rounded bg-surface px-1 text-[9px] text-muted">
                          {t("archived")}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted">
                      <span className="min-w-0 truncate">
                        {path.isOwner ? t("ownerYou") : path.owner.name} ·{" "}
                        {t("resources", { count: path.nodeCount })}
                      </span>
                      <span
                        className={`ms-auto inline-flex shrink-0 items-center gap-1 text-[9px] ${
                          activeCount > 0 ? "text-accent/90" : "text-muted/65"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            activeCount > 0 ? "bg-accent" : "bg-muted/50"
                          }`}
                        />
                        {activeCount > 0 ? t("pathActive") : t("pathInactive")}
                      </span>
                    </span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {model.paths.some((path) => path.visible && path.hasMoreNodes) ? (
          <button
            className="mt-3 w-full rounded-md border border-border/70 px-2.5 py-2 text-[11px] text-muted transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-60"
            data-testid="journey-atlas-load-more"
            disabled={loadingMore}
            onClick={onLoadMore}
            type="button"
          >
            {loadingMore ? t("loadingMore") : t("loadMoreResources")}
          </button>
        ) : null}

        <button
          className="mt-3 text-[10px] text-muted underline underline-offset-2 hover:text-ink"
          onClick={onToggleArchived}
          type="button"
        >
          {showArchived ? t("hiddenPath") : t("archived")}
        </button>
      </div>

      <div className="shrink-0 border-t border-border/60 px-3 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{t("legend")}</p>
        <ul className="mt-1.5 space-y-1 text-[10px] text-muted">
          <li className="flex items-center gap-2">
            <span className="flex flex-col gap-0.5">
              <span className="h-1 w-5 rounded-full" style={pathThreadSwatchStyle("teal")} />
              <span className="h-1 w-5 rounded-full" style={pathThreadSwatchStyle("rose")} />
              <span className="h-1 w-5 rounded-full" style={pathThreadSwatchStyle("violet")} />
            </span>
            {t("legendPathColor")}
          </li>
          <li className="flex items-center gap-2">
            <span className="flex items-center gap-0.5">
              <span className="h-1.5 w-1.5 rounded-full border border-ivory/80" />
              <span className="h-1.5 w-1.5 rounded-full border border-ivory/50" />
            </span>
            {t("legendShared")}
          </li>
          <li className="flex items-center gap-2">
            <span className="flex gap-0.5">
              <span className="h-1.5 w-1.5 rotate-45 bg-lapis/80" />
              <span className="h-1.5 w-1.5 rounded-full bg-accent/80" />
              <span className="h-1.5 w-1.5 bg-gold" />
            </span>
            {t("legendTypeShape")}
          </li>
          <li className="flex items-center gap-2">
            <span className="text-[9px]">↕</span>
            {t("legendElevation")}
          </li>
        </ul>
        <p className="mt-2 text-[9px] text-muted">
          {t("generated", {
            time: new Intl.DateTimeFormat(locale, {
              dateStyle: "medium",
              timeStyle: "short"
            }).format(new Date(model.generatedAt))
          })}
        </p>
      </div>
    </>
  );
}

function CameraPresetButton({
  mode,
  label,
  active,
  onSelect
}: {
  mode: "home" | "top" | "angled";
  label: string;
  active: boolean;
  onSelect: (mode: "home" | "top" | "angled") => void;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={`rf-journey-tap inline-flex h-7 items-center gap-1 rounded-md px-2 text-[10px] font-medium transition-colors ${
        active
          ? "bg-accent/15 text-accent ring-1 ring-inset ring-accent/30"
          : "text-muted hover:bg-raised/70 hover:text-ink"
      }`}
      onClick={() => onSelect(mode)}
      type="button"
    >
      <ShellIcon name={mode === "top" ? "layers" : mode === "angled" ? "cube" : "journey"} size={12} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function JourneyScopeSelector({
  journeys,
  currentJourneyId,
  paths,
  focusedPathId,
  open,
  onToggle,
  onClose,
  onFocus,
  onSwitchJourney,
  onCreateJourney,
  onUpdateJourney,
  onManage,
  canManage
}: {
  journeys: JourneyDto[];
  currentJourneyId: string | null;
  paths: JourneySnapshotDto["paths"];
  focusedPathId: string | null;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onFocus: (pathId: string | null) => void;
  onSwitchJourney: (journeyId: string) => void;
  onCreateJourney: (name: string, description: string) => Promise<JourneyDto>;
  onUpdateJourney: (
    journeyId: string,
    input: { name?: string; description?: string | null; archived?: boolean }
  ) => Promise<JourneyDto>;
  onManage: () => void;
  canManage: boolean;
}) {
  const t = useTranslations("journeyAtlas");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const focused = paths.find((path) => path.id === focusedPathId) ?? null;
  const currentJourney = journeys.find((journey) => journey.id === currentJourneyId) ?? null;
  const activePaths = paths.filter((path) => path.archivedAt === null);
  const collaborators = Array.from(
    new Set(
      activePaths.map((path) => (path.isOwner ? t("ownerYou") : path.owner.name))
    )
  );
  const trimmed = query.trim().toLocaleLowerCase();
  const visiblePaths = trimmed
    ? paths.filter((path) =>
        [
          path.name,
          path.isOwner ? t("ownerYou") : path.owner.name,
          ...path.nodes.map((node) => node.target.title)
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(trimmed)
      )
    : paths;

  useEffect(() => {
    if (!open) {
      setQuery("");
      setCreateOpen(false);
      setCreateError(null);
      setNewName("");
      setNewDescription("");
      setEditOpen(false);
      setUpdateError(null);
      setEditName("");
      setEditDescription("");
    }
  }, [open]);

  useEffect(() => {
    setEditOpen(false);
    setUpdateError(null);
  }, [currentJourneyId]);

  async function submitJourney(event: React.FormEvent) {
    event.preventDefault();
    if (newName.trim().length === 0) {
      setCreateError(t("journeyNameRequired"));
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await onCreateJourney(newName.trim(), newDescription);
      setCreateOpen(false);
      setNewName("");
      setNewDescription("");
      onClose();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : t("journeyCreateError"));
    } finally {
      setCreating(false);
    }
  }

  async function submitJourneyUpdate(event: React.FormEvent) {
    event.preventDefault();
    if (!currentJourney || updating) return;
    if (editName.trim().length === 0) {
      setUpdateError(t("journeyNameRequired"));
      return;
    }
    setUpdating(true);
    setUpdateError(null);
    try {
      await onUpdateJourney(currentJourney.id, {
        name: editName.trim(),
        description: editDescription.trim() || null
      });
      setEditOpen(false);
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t("journeyUpdateError"));
    } finally {
      setUpdating(false);
    }
  }

  async function toggleJourneyArchive() {
    if (!currentJourney || updating) return;
    const archiving = currentJourney.archivedAt === null;
    if (archiving && !window.confirm(t("archiveJourneyConfirm"))) return;
    setUpdating(true);
    setUpdateError(null);
    try {
      await onUpdateJourney(currentJourney.id, { archived: archiving });
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : t("journeyUpdateError"));
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="relative" data-testid="journey-selector">
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors ${
          focused
            ? "border-accent/45 bg-accent/[0.08] text-ink"
            : "border-border/70 bg-surface/55 text-ink hover:border-accent/35"
        }`}
        data-testid="journey-selector-trigger"
        onClick={onToggle}
        title={t("selectorHint")}
        type="button"
      >
        <ShellIcon className="text-accent" name="journey" size={13} />
        <span className="hidden text-[9px] font-semibold uppercase tracking-[0.14em] text-muted sm:inline">
          {t("journeySelector")}
        </span>
        <span className="max-w-[170px] truncate text-[11px] font-medium">
          {focused
            ? `${currentJourney?.name ?? t("journeySelector")} · ${focused.name}`
            : (currentJourney?.name ?? t("selectorAll"))}
        </span>
        <ShellIcon
          className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}
          name="chevron"
          size={12}
        />
      </button>

      {open ? (
        <>
          <button
            aria-label={t("close")}
            className="fixed inset-0 z-40 cursor-default"
            onClick={onClose}
            tabIndex={-1}
            type="button"
          />
          <div
            aria-label={t("journeySelector")}
            className="absolute start-0 top-full z-50 mt-1.5 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border/80 bg-surface p-2 shadow-overlay"
            role="menu"
          >
            <div className="px-2 pb-2 pt-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-accent">
                {t("journeySelector")}
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted">{t("selectorHint")}</p>
            </div>

            <div className="flex items-center gap-2 px-2 pb-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">
                {t("journeys")}
              </p>
              <span className="rf-tabular text-[9px] text-muted">{journeys.length}</span>
              <div className="ms-auto flex flex-wrap items-center gap-1">
                {currentJourney?.canManage ? (
                  <>
                    <button
                      className="inline-flex items-center gap-1 rounded border border-border/70 px-1.5 py-0.5 text-[9px] text-muted hover:border-accent/40 hover:text-accent"
                      data-testid="journey-edit-trigger"
                      onClick={() => {
                        setEditOpen((value) => !value);
                        setEditName(currentJourney.name);
                        setEditDescription(currentJourney.description ?? "");
                        setUpdateError(null);
                      }}
                      type="button"
                    >
                      {t("editJourney")}
                    </button>
                    <button
                      className="inline-flex items-center gap-1 rounded border border-border/70 px-1.5 py-0.5 text-[9px] text-muted hover:border-accent/40 hover:text-accent disabled:opacity-50"
                      data-testid="journey-archive-toggle"
                      disabled={updating}
                      onClick={() => void toggleJourneyArchive()}
                      type="button"
                    >
                      {currentJourney.archivedAt ? t("restoreJourney") : t("archiveJourney")}
                    </button>
                  </>
                ) : null}
                {canManage ? (
                  <button
                    className="inline-flex items-center gap-1 rounded border border-border/70 px-1.5 py-0.5 text-[9px] text-muted hover:border-accent/40 hover:text-accent"
                    data-testid="journey-new-trigger"
                    onClick={() => {
                      setCreateOpen((value) => !value);
                      setCreateError(null);
                    }}
                    type="button"
                  >
                    <ShellIcon name="plus" size={11} />
                    {t("journeyNew")}
                  </button>
                ) : null}
              </div>
            </div>

            {currentJourney?.archivedAt ? (
              <p className="mx-2 mb-2 rounded border border-warning-border bg-warning-surface px-2 py-1 text-[10px] text-warning" role="status">
                {t("journeyArchivedNotice")}
              </p>
            ) : null}

            {editOpen && currentJourney ? (
              <form
                className="mx-2 mb-2 space-y-2 rounded-md border border-accent/30 bg-surface/60 p-2"
                data-testid="journey-edit-form"
                onSubmit={submitJourneyUpdate}
              >
                <p className="text-[10px] font-semibold text-accent">{t("editingJourney")}</p>
                <label className="block text-[10px] text-muted">
                  {t("journeyNameLabel")}
                  <input
                    autoFocus
                    className="mt-1 h-8 w-full rounded-md border border-control/60 bg-canvas/60 px-2 text-xs text-ink"
                    data-testid="journey-edit-name"
                    maxLength={120}
                    onChange={(event) => setEditName(event.target.value)}
                    value={editName}
                  />
                </label>
                <label className="block text-[10px] text-muted">
                  {t("journeyDescriptionLabel")}
                  <textarea
                    className="mt-1 min-h-[54px] w-full resize-y rounded-md border border-border/70 bg-canvas/60 px-2 py-1.5 text-xs text-ink"
                    data-testid="journey-edit-description"
                    maxLength={2000}
                    onChange={(event) => setEditDescription(event.target.value)}
                    value={editDescription}
                  />
                </label>
                <p className="text-[9px] leading-relaxed text-muted">{t("journeyEditHint")}</p>
                {updateError ? (
                  <p className="text-[10px] text-danger" role="alert">
                    {updateError}
                  </p>
                ) : null}
                <div className="flex items-center gap-2">
                  <button
                    className="rounded-md bg-accent px-2.5 py-1 text-[10px] font-semibold text-accent-contrast disabled:opacity-50"
                    data-testid="journey-edit-submit"
                    disabled={updating}
                    type="submit"
                  >
                    {updating ? t("savingJourney") : t("saveJourney")}
                  </button>
                  <button
                    className="rounded-md px-2 py-1 text-[10px] text-muted hover:text-ink"
                    onClick={() => setEditOpen(false)}
                    type="button"
                  >
                    {t("cancel")}
                  </button>
                </div>
              </form>
            ) : null}

            {createOpen ? (
              <form
                className="mx-2 mb-2 space-y-2 rounded-md border border-accent/30 bg-surface/60 p-2"
                data-testid="journey-create-form"
                onSubmit={submitJourney}
              >
                <label className="block text-[10px] text-muted">
                  {t("journeyNameLabel")}
                  <input
                    autoFocus
                    className="mt-1 h-8 w-full rounded-md border border-control/60 bg-canvas/60 px-2 text-xs text-ink"
                    data-testid="journey-name-input"
                    maxLength={120}
                    onChange={(event) => setNewName(event.target.value)}
                    placeholder={t("journeyNamePlaceholder")}
                    value={newName}
                  />
                </label>
                <label className="block text-[10px] text-muted">
                  {t("journeyDescriptionLabel")}
                  <textarea
                    className="mt-1 min-h-[54px] w-full resize-y rounded-md border border-border/70 bg-canvas/60 px-2 py-1.5 text-xs text-ink"
                    data-testid="journey-description-input"
                    maxLength={2000}
                    onChange={(event) => setNewDescription(event.target.value)}
                    placeholder={t("journeyDescriptionPlaceholder")}
                    value={newDescription}
                  />
                </label>
                {createError ? (
                  <p className="text-[10px] text-danger" role="alert">
                    {createError}
                  </p>
                ) : null}
                <div className="flex items-center gap-2">
                  <button
                    className="rounded-md bg-accent px-2.5 py-1 text-[10px] font-semibold text-accent-contrast disabled:opacity-50"
                    data-testid="journey-create-submit"
                    disabled={creating}
                    type="submit"
                  >
                    {creating ? t("journeyCreating") : t("journeyCreateAction")}
                  </button>
                  <button
                    className="rounded-md px-2 py-1 text-[10px] text-muted hover:text-ink"
                    onClick={() => setCreateOpen(false)}
                    type="button"
                  >
                    {t("cancel")}
                  </button>
                </div>
              </form>
            ) : null}

            {updateError && !editOpen ? (
              <p className="mx-2 mb-2 text-[10px] text-danger" role="alert">
                {updateError}
              </p>
            ) : null}
            <div className="max-h-[170px] space-y-0.5 overflow-y-auto">
              {journeys.length === 0 ? (
                <p className="px-2 py-2 text-[10px] text-muted">{t("journeysEmpty")}</p>
              ) : null}
              {journeys.map((journey) => {
                const active = journey.id === currentJourneyId;
                return (
                  <button
                    aria-checked={active}
                    className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-1.5 text-start transition-colors ${
                      active
                        ? "border-accent/45 bg-accent/[0.09]"
                        : "border-transparent hover:bg-raised/70"
                    }`}
                    data-journey-id={journey.id}
                    key={journey.id}
                    onClick={() => onSwitchJourney(journey.id)}
                    role="menuitemradio"
                    type="button"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-accent/10 text-accent">
                      <ShellIcon name="journey" size={11} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-ink">{journey.name}</span>
                        {journey.archivedAt ? (
                          <span className="rounded bg-surface px-1 text-[9px] text-muted">
                            {t("archived")}
                          </span>
                        ) : null}
                        {active ? (
                          <span className="ms-auto shrink-0 rounded bg-accent/15 px-1 text-[9px] font-medium text-accent">
                            {t("journeyCurrent")}
                          </span>
                        ) : null}
                      </span>
                      {journey.description ? (
                        <span className="mt-0.5 line-clamp-1 block text-[10px] text-muted">
                          {journey.description}
                        </span>
                      ) : null}
                      <span className="mt-0.5 block truncate text-[9px] text-muted/75">
                        {t("journeyCreatedBy", {
                          name: journey.isCreator ? t("ownerYou") : journey.createdBy.name
                        })}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="my-2 border-t border-border/60" />

            <div className="px-2 pb-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">
                {t("selectorPaths")}
              </p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-muted/80">
                {t("selectorPathsHint")}
              </p>
            </div>
            <button
              aria-checked={focusedPathId === null}
              className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-2 text-start transition-colors ${
                focusedPathId === null
                  ? "border-accent/45 bg-accent/[0.09]"
                  : "border-transparent hover:bg-raised/70"
              }`}
              onClick={() => onFocus(null)}
              role="menuitemradio"
              type="button"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-accent/45 bg-accent/10 text-accent">
                <ShellIcon name="journey" size={12} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-ink">{t("selectorAll")}</span>
                  {focusedPathId === null ? (
                    <span className="rounded bg-accent/15 px-1 text-[9px] font-medium text-accent">
                      {t("selectorFocused")}
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-[10px] leading-relaxed text-muted">
                  {t("selectorAllHint")}
                </span>
                <span className="mt-1 block truncate text-[10px] text-muted/80">
                  {t("selectorCollaborators", { count: collaborators.length })} ·{" "}
                  {collaborators.join(" · ")}
                </span>
              </span>
            </button>
            <div className="relative mx-2 mb-1.5 mt-2">
              <ShellIcon
                className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-muted"
                name="search"
                size={12}
              />
              <input
                aria-label={t("selectorSearch")}
                className="h-7 w-full rounded-md border border-border/70 bg-surface/60 ps-7 pe-2 text-[11px] text-ink placeholder:text-muted focus:border-accent/50"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("selectorSearch")}
                value={query}
              />
            </div>
            <div className="max-h-[200px] space-y-0.5 overflow-y-auto">
              {visiblePaths.length === 0 ? (
                <p className="px-2 py-3 text-[10px] text-muted">{t("selectorNoMatches")}</p>
              ) : null}
              {visiblePaths.map((path) => {
                const active = focusedPathId === path.id;
                const pathActive = path.nodes.some((node) => node.status === "ACTIVE");
                return (
                  <button
                    aria-checked={active}
                    className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-2 text-start transition-colors ${
                      active
                        ? "border-accent/45 bg-accent/[0.09]"
                        : "border-transparent hover:bg-raised/70"
                    }`}
                    key={path.id}
                    onClick={() => onFocus(path.id)}
                    role="menuitemradio"
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-6 shrink-0 rounded-full"
                      style={pathThreadSwatchStyle(path.colorKey)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-ink">{path.name}</span>
                        {path.archivedAt ? (
                          <span className="rounded bg-surface px-1 text-[9px] text-muted">
                            {t("archived")}
                          </span>
                        ) : null}
                        {active ? (
                          <span className="ms-auto shrink-0 rounded bg-accent/15 px-1 text-[9px] font-medium text-accent">
                            {t("selectorFocused")}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted">
                        <span className="min-w-0 truncate">
                          {path.isOwner ? t("ownerYou") : path.owner.name} ·{" "}
                          {t("resources", { count: path.nodeCount })}
                        </span>
                        <span
                          className={`ms-auto inline-flex shrink-0 items-center gap-1 text-[9px] ${
                            pathActive ? "text-accent/90" : "text-muted/65"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              pathActive ? "bg-accent" : "bg-muted/50"
                            }`}
                          />
                          {pathActive ? t("pathActive") : t("pathInactive")}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 border-t border-border/60 px-2 pt-2 text-[9px] leading-relaxed text-muted/75">
              {t("selectorCanonicalNote")}
            </p>
            {canManage ? (
              <button
                className="mt-2 flex w-full items-center gap-2 rounded-md border border-border/70 px-2.5 py-2 text-start text-[11px] text-muted transition-colors hover:border-accent/40 hover:bg-raised/70 hover:text-accent"
                onClick={onManage}
                title={t("selectorManageHint")}
                type="button"
              >
                <ShellIcon name="layers" size={13} />
                {t("selectorManage")}
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

function PathScopePill({
  paths,
  focusedPathId,
  hoveredPathId,
  onClear
}: {
  paths: JourneySnapshotDto["paths"];
  focusedPathId: string | null;
  hoveredPathId: string | null;
  onClear: () => void;
}) {
  const t = useTranslations("journeyAtlas");
  const hovered = hoveredPathId ? paths.find((path) => path.id === hoveredPathId) : null;
  const focused = focusedPathId ? paths.find((path) => path.id === focusedPathId) : null;
  const shown = hovered ?? focused;
  if (!shown) return null;
  const isFocus = shown.id === focusedPathId;
  const pathActive = shown.nodes.some((node) => node.status === "ACTIVE");
  return (
    <div
      className="rf-journey-controls pointer-events-auto absolute bottom-3 end-3 z-20 hidden max-w-[230px] items-center gap-2 rounded-full border border-border/70 py-1 pe-1.5 ps-2.5 text-[10px] shadow-overlay backdrop-blur sm:flex"
      data-testid="path-scope-pill"
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-5 shrink-0 rounded-full"
        style={pathThreadSwatchStyle(shown.colorKey)}
      />
      <span className="min-w-0 flex-1 truncate">
        <span className="block truncate font-medium text-ink">{shown.name}</span>
        <span className="block truncate text-[9px] text-muted">
          {shown.isOwner ? t("ownerYou") : shown.owner.name} ·{" "}
          {pathActive ? t("pathActive") : t("pathInactive")}
        </span>
      </span>
      {isFocus ? (
        <button
          aria-label={t("clearPathFocus")}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-ink"
          onClick={onClear}
          type="button"
        >
          <ShellIcon name="close" size={11} />
        </button>
      ) : (
        <span className="shrink-0 rounded-full bg-accent/10 px-1.5 py-0.5 text-[8px] uppercase tracking-[0.1em] text-accent/85">
          {t("pathHoverPreview")}
        </span>
      )}
    </div>
  );
}

function Legend() {
  const t = useTranslations("journeyAtlas");
  const tStatus = useTranslations("journeyNodeStatus");
  return (
    <div className="rf-journey-legend pointer-events-none absolute end-3 top-3 z-10 hidden w-[196px] rounded-md border border-border/60 px-2.5 py-2 backdrop-blur md:block">
      <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">{t("legend")}</p>
      <ul className="mt-1 space-y-0.5 text-[10px] text-muted">
        {STATUS_ORDER.map((status) => (
          <li className="flex items-center gap-1.5" key={status}>
            <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status]}`} />
            {tStatus(status)}
          </li>
        ))}
      </ul>
      <div className="mt-2 space-y-1 border-t border-border/50 pt-2 text-[9px] leading-snug text-muted">
        <p className="flex items-center gap-1.5">
          <span className="flex -space-x-0.5">
            <span className="h-1 w-4 rounded-full" style={pathThreadSwatchStyle("teal")} />
            <span className="h-1 w-4 rounded-full" style={pathThreadSwatchStyle("rose")} />
          </span>
          {t("legendThreadPattern")}
        </p>
        <p className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rotate-45 rounded-sm bg-accent" />
          {t("legendPorts")}
        </p>
        <p className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-ivory/80" />
          {t("legendConnected")}
        </p>
      </div>
    </div>
  );
}

function NodePanel({
  workspaceId,
  currentUserId,
  role,
  node,
  detailTab,
  onTabChange,
  onInspect,
  onOpenReport,
  onNudge,
  onResetPosition,
  onGalaxyEnter,
  journeyId,
  layoutScope,
  canEditLayout,
  tType,
  tStatus,
  compact = false
}: {
  workspaceId: string;
  currentUserId: string;
  role: JourneySnapshotDto["viewer"]["role"];
  node: AtlasNode | null;
  detailTab: "details" | "report";
  onTabChange: (tab: "details" | "report") => void;
  onInspect: () => void;
  onOpenReport: () => void;
  onNudge: (dx: number, dz: number) => void;
  onResetPosition: () => void;
  onGalaxyEnter: () => void;
  journeyId: string | null;
  layoutScope: "shared" | "personal";
  canEditLayout: boolean;
  tType: ReturnType<typeof useTranslations>;
  tStatus: ReturnType<typeof useTranslations>;
  compact?: boolean;
}) {
  const t = useTranslations("journeyAtlas");
  return (
    <div className="rf-journey-panel flex min-h-0 flex-col">
      <div
        aria-label={t("nodeDetails")}
        className="rf-journey-panel-tabs sticky top-0 z-10 flex gap-1 border-b border-border/60 px-3 py-2 backdrop-blur"
        role="tablist"
      >
        <button
          aria-selected={detailTab === "details"}
          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
            detailTab === "details"
              ? "bg-accent/10 text-accent ring-1 ring-inset ring-accent/25"
              : "text-muted hover:bg-raised hover:text-ink"
          }`}
          data-testid="node-tab-details"
          onClick={() => onTabChange("details")}
          role="tab"
          type="button"
        >
          {t("tabDetails")}
        </button>
        <button
          aria-selected={detailTab === "report"}
          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
            detailTab === "report"
              ? "bg-accent/10 text-accent ring-1 ring-inset ring-accent/25"
              : "text-muted hover:bg-raised hover:text-ink"
          }`}
          data-testid="node-tab-report"
          disabled={!node}
          onClick={() => onTabChange("report")}
          role="tab"
          type="button"
        >
          {t("tabReport")}
        </button>
      </div>
      {detailTab === "report" && node ? (
        <NodeReportPanel
          currentUserId={currentUserId}
          key={node.key}
          node={node}
          role={role}
          workspaceId={workspaceId}
        />
      ) : (
        <NodeDetails
          canEditLayout={canEditLayout}
          compact={compact}
          journeyId={journeyId}
          layoutScope={layoutScope}
          node={node}
          onGalaxyEnter={onGalaxyEnter}
          onInspect={onInspect}
          onNudge={onNudge}
          onOpenReport={onOpenReport}
          onResetPosition={onResetPosition}
          tStatus={tStatus}
          tType={tType}
          workspaceId={workspaceId}
        />
      )}
    </div>
  );
}

function NodeDetails({
  node,
  workspaceId,
  journeyId,
  layoutScope,
  onGalaxyEnter,
  onInspect,
  onOpenReport,
  onNudge,
  onResetPosition,
  canEditLayout,
  tType,
  tStatus,
  compact = false
}: {
  node: AtlasNode | null;
  workspaceId: string;
  journeyId: string | null;
  layoutScope: "shared" | "personal";
  onGalaxyEnter: () => void;
  onInspect: () => void;
  onOpenReport: () => void;
  onNudge: (dx: number, dz: number) => void;
  onResetPosition: () => void;
  canEditLayout: boolean;
  tType: ReturnType<typeof useTranslations>;
  tStatus: ReturnType<typeof useTranslations>;
  compact?: boolean;
}) {
  const t = useTranslations("journeyAtlas");
  if (!node) {
    return (
      <div className={`${compact ? "" : "p-4"} rounded-lg border border-dashed border-border/70 p-4`}>
        <ShellIcon className="text-muted" name="inspect" size={20} />
        <p className="mt-2 text-xs leading-relaxed text-muted">{t("noSelection")}</p>
      </div>
    );
  }
  return (
    <div className={`rf-journey-node-details ${compact ? "px-4 pb-4" : "p-4"}`} data-testid="node-details">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
            {tType(node.entityType)}
          </p>
          <h2 className="mt-1 text-base font-semibold leading-snug text-ink">{node.title}</h2>
          {node.subtitle ? (
            <p className="mt-1 break-words text-[11px] leading-relaxed text-muted">{node.subtitle}</p>
          ) : null}
        </div>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded-md border border-border/70 px-1.5 py-0.5 text-[9px] font-medium ${statusClass(node.status)}`}>
            {tStatus(node.status)}
          </span>
          {node.targetArchived ? (
            <span className="rounded-md border border-border/70 px-1.5 py-0.5 text-[9px] text-muted">
              {t("archived")}
            </span>
          ) : null}
        </span>
      </div>

      {node.shared ? (
        <p className="mt-3 rounded-md border border-ivory/20 bg-ivory/[0.04] px-2 py-1.5 text-[10px] text-ivory/85">
          {t("sharedBy", { count: node.participants.length })}
        </p>
      ) : null}

      {node.entityType === "PAPER" ? (
        <div className="mt-4" data-testid="journey-galaxy-portal">
          <GalaxyPortal
            compact
            onBeforeEnter={onGalaxyEnter}
            origin={buildJourneyGalaxyOrigin({
              journeyId,
              layout: layoutScope,
              entityType: "PAPER",
              entityId: node.entityId
            })}
            paperId={node.entityId}
            workspaceId={workspaceId}
          />
        </div>
      ) : null}

      <section className="mt-4">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {t("pathOwnership")}
        </h3>
        <ul className="mt-1.5 space-y-1.5" data-testid="node-participants">
          {node.participants.map((participant) => (
            <li className="flex items-start gap-2" key={participant.pathId}>
              <span
                aria-hidden="true"
                className="mt-1.5 h-1.5 w-5 shrink-0 rounded-full"
                style={pathThreadSwatchStyle(participant.colorKey)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-ink">{participant.pathName}</span>
                <span className="block truncate text-[10px] text-muted">
                  {participant.ownerName || t("ownerYou")} · {tStatus(participant.nodeStatus)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            {t("positionHeading")}
          </h3>
          {node.manualPosition ? (
            <span className="rounded bg-lapis/15 px-1.5 py-0.5 text-[9px] text-lapis">
              {t("positionManualBadge")}
            </span>
          ) : (
            <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] text-muted">
              {t("positionAutoBadge")}
            </span>
          )}
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-muted/80">
          {node.manualPosition
            ? t("positionManual", { name: node.positionUpdatedBy ?? t("ownerYou") })
            : t("positionAuto")}
        </p>
        {canEditLayout ? (
          <div className="mt-2 flex items-start gap-3">
            <div className="grid shrink-0 grid-cols-3 gap-1" data-testid="node-position-pad">
              <span aria-hidden="true" />
              <button
                aria-label={t("moveUp")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 text-xs text-muted hover:border-accent/40 hover:text-accent"
                data-testid="node-nudge-up"
                onClick={() => onNudge(0, -LAYOUT_NUDGE_STEP)}
                type="button"
              >
                ↑
              </button>
              <span aria-hidden="true" />
              <button
                aria-label={t("moveLeft")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 text-xs text-muted hover:border-accent/40 hover:text-accent"
                data-testid="node-nudge-left"
                onClick={() => onNudge(-LAYOUT_NUDGE_STEP, 0)}
                type="button"
              >
                ←
              </button>
              <button
                aria-label={t("resetPosition")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
                data-testid="node-reset-position"
                disabled={!node.manualPosition}
                onClick={onResetPosition}
                title={t("resetPosition")}
                type="button"
              >
                ⌂
              </button>
              <button
                aria-label={t("moveRight")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 text-xs text-muted hover:border-accent/40 hover:text-accent"
                data-testid="node-nudge-right"
                onClick={() => onNudge(LAYOUT_NUDGE_STEP, 0)}
                type="button"
              >
                →
              </button>
              <span aria-hidden="true" />
              <button
                aria-label={t("moveDown")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 text-xs text-muted hover:border-accent/40 hover:text-accent"
                data-testid="node-nudge-down"
                onClick={() => onNudge(0, LAYOUT_NUDGE_STEP)}
                type="button"
              >
                ↓
              </button>
              <span aria-hidden="true" />
            </div>
            <p className="text-[10px] leading-relaxed text-muted/80">{t("positionPadHint")}</p>
          </div>
        ) : null}
      </section>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-3">
        <button
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-contrast hover:opacity-90"
          data-testid="open-node-report"
          onClick={onOpenReport}
          type="button"
        >
          <ShellIcon name="reports" size={13} />
          {t("openReport")}
        </button>
        {node.entityType !== "TOPIC" ? (
          <button
            className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2.5 py-1.5 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
            onClick={onInspect}
            type="button"
          >
            <ShellIcon name="inspect" size={13} />
            {t("inspect")}
          </button>
        ) : null}
        <Link
          className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2.5 py-1.5 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
          href={node.href}
        >
          {t("openCanonical")}
          <ShellIcon name="external" size={12} />
        </Link>
      </div>
    </div>
  );
}

function statusClass(status: JourneyNodeStatusValue): string {
  switch (status) {
    case "COMPLETED":
      return "border-success/30 text-success";
    case "ACTIVE":
      return "border-accent/30 text-accent";
    case "BLOCKED":
      return "border-danger/30 text-danger";
    case "ABANDONED":
      return "border-border text-muted";
    default:
      return "border-lapis/30 text-lapis";
  }
}

export { ENTITY_ORDER };
