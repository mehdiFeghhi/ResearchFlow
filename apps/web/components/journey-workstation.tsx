"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  JOURNEY_COLOR_KEYS,
  JOURNEY_ENTITY_TYPES,
  JOURNEY_NODE_PAGE_DEFAULT,
  JOURNEY_NODE_STATUSES,
  type JourneyColorKeyValue,
  type JourneyEntityTypeValue,
  type JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import type {
  JourneyCandidateDto,
  JourneyNodeDto,
  JourneyPathDto,
  JourneySnapshotDto,
  JourneyTargetDto
} from "@/lib/journey";

const PATH_COLORS: Record<JourneyColorKeyValue, string> = {
  indigo: "#4f46e5",
  teal: "#0f766e",
  rose: "#be123c",
  amber: "#b45309",
  violet: "#7e22ce",
  cyan: "#0e7490",
  olive: "#4d7c0f",
  slate: "#475569"
};

const TYPE_GLYPHS: Record<JourneyEntityTypeValue, string> = {
  PAPER: "¶",
  TASK: "✓",
  TOPIC: "#",
  REPORT: "▤",
  FINDING: "◆",
  WEBSITE: "◈"
};

/** Must match the server default; the API clamps to its own maximum. */
const JOURNEY_CLIENT_PAGE_SIZE = JOURNEY_NODE_PAGE_DEFAULT;

function entityKey(node: Pick<JourneyNodeDto, "entityType" | "entityId">): string {
  return `${node.entityType}:${node.entityId}`;
}

type JourneyView = "path" | "team";

type JourneyUrlSelection = {
  pathId: string | null;
  nodeId: string | null;
  entityType: JourneyEntityTypeValue | null;
  entityId: string | null;
  view: JourneyView;
  includeArchived: boolean;
};

function isJourneyEntityType(value: string | null): value is JourneyEntityTypeValue {
  return typeof value === "string" && (JOURNEY_ENTITY_TYPES as readonly string[]).includes(value);
}

function readJourneySelection(): JourneyUrlSelection {
  if (typeof window === "undefined") {
    return { pathId: null, nodeId: null, entityType: null, entityId: null, view: "path", includeArchived: false };
  }
  const params = new URLSearchParams(window.location.search);
  const rawEntityType = params.get("entityType");
  const entityType = isJourneyEntityType(rawEntityType) ? rawEntityType : null;
  const entityId = params.get("entityId");
  const includeArchived = params.get("includeArchived");
  return {
    pathId: params.get("path"),
    nodeId: params.get("node"),
    entityType,
    entityId: entityType && entityId ? entityId : null,
    view: params.get("view") === "team" ? "team" : "path",
    includeArchived: includeArchived === "1" || includeArchived === "true"
  };
}

function pathColor(key: JourneyColorKeyValue): string {
  return PATH_COLORS[key] ?? PATH_COLORS.slate;
}

function isJourneyNodeStatus(value: string): value is JourneyNodeStatusValue {
  return (JOURNEY_NODE_STATUSES as readonly string[]).includes(value);
}

function formatDate(value: string | null, locale: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

function targetMetadata(
  target: JourneyTargetDto,
  labels: {
    authors: string;
    source: string;
    doi: string;
    assignee: string;
    due: string;
    priority: string;
    author: string;
    visibility: string;
    paper: string;
    provenance: string;
    status: string;
  },
  taskStatus: (value: string) => string,
  priority: (value: string) => string,
  outputStatus: (value: string) => string,
  provenance: (value: string) => string,
  visibility: (value: string) => string
): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [];
  switch (target.entityType) {
    case "PAPER":
      if (target.authors) rows.push({ label: labels.authors, value: target.authors });
      if (target.source) rows.push({ label: labels.source, value: target.source });
      if (target.doi) rows.push({ label: labels.doi, value: target.doi });
      break;
    case "TASK":
      rows.push({ label: labels.status, value: taskStatus(target.status) });
      rows.push({ label: labels.priority, value: priority(target.priority) });
      if (target.assigneeName) rows.push({ label: labels.assignee, value: target.assigneeName });
      break;
    case "REPORT":
      rows.push({ label: labels.status, value: outputStatus(target.status) });
      rows.push({ label: labels.author, value: target.authorName });
      rows.push({ label: labels.visibility, value: visibility(target.visibility) });
      if (target.paperTitle) rows.push({ label: labels.paper, value: target.paperTitle });
      break;
    case "FINDING":
      rows.push({ label: labels.status, value: outputStatus(target.status) });
      rows.push({ label: labels.provenance, value: provenance(target.provenance) });
      rows.push({ label: labels.author, value: target.authorName });
      rows.push({ label: labels.visibility, value: visibility(target.visibility) });
      if (target.paperTitle) rows.push({ label: labels.paper, value: target.paperTitle });
      break;
    case "WEBSITE":
      rows.push({ label: labels.source, value: target.domain });
      rows.push({ label: labels.status, value: target.resourceType });
      break;
    case "TOPIC":
      break;
  }
  return rows;
}

export function JourneyWorkstation({ initialSnapshot }: { initialSnapshot: JourneySnapshotDto }) {
  const t = useTranslations("journey");
  const tColor = useTranslations("journeyColor");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const tTaskStatus = useTranslations("researchTaskStatus");
  const tPriority = useTranslations("researchTaskPriority");
  const tOutputStatus = useTranslations("researchOutputStatus");
  const tProvenance = useTranslations("researchFindingProvenance");
  const tVisibility = useTranslations("visibility");
  const locale = useLocale();

  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(() => {
    const own = initialSnapshot.paths.find((path) => path.isOwner && !path.archivedAt);
    return own?.id ?? initialSnapshot.paths[0]?.id ?? null;
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [view, setView] = useState<"path" | "team">("path");
  const [showArchived, setShowArchived] = useState(false);
  const [newPathName, setNewPathName] = useState("");
  const [candidateType, setCandidateType] = useState<JourneyEntityTypeValue>("PAPER");
  const [candidateQuery, setCandidateQuery] = useState("");
  const [candidates, setCandidates] = useState<JourneyCandidateDto[]>([]);
  const [candidateId, setCandidateId] = useState("");
  const [candidateStatus, setCandidateStatus] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingPath, setEditingPath] = useState(false);
  const [pathName, setPathName] = useState("");
  const [pathColorKey, setPathColorKey] = useState<JourneyColorKeyValue>("teal");
  const [pathEditError, setPathEditError] = useState<string | null>(null);
  const initialSelectionRef = useRef(false);
  const [urlSyncReady, setUrlSyncReady] = useState(false);

  const allNodes = useMemo(
    () => snapshot.paths.flatMap((path) => path.nodes.map((node) => ({ path, node }))),
    [snapshot]
  );
  const selectedPath = snapshot.paths.find((path) => path.id === selectedPathId) ?? null;
  const selectedEntry = allNodes.find((entry) => entry.node.id === selectedNodeId) ?? null;

  const teamNodes = useMemo(() => {
    const unique = new Map<string, JourneyNodeDto>();
    for (const path of snapshot.paths) {
      for (const node of path.nodes) {
        const key = entityKey(node);
        if (!unique.has(key)) unique.set(key, node);
      }
    }
    return [...unique.values()].sort((a, b) =>
      a.target.title.localeCompare(b.target.title, undefined, { sensitivity: "base" })
    );
  }, [snapshot]);

  const loadCandidates = useCallback(
    async (type: JourneyEntityTypeValue, query: string) => {
      setCandidateStatus("loading");
      try {
        const params = new URLSearchParams({ type });
        if (query.trim()) params.set("q", query.trim());
        const response = await fetch(
          `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/candidates?${params.toString()}`
        );
        if (!response.ok) throw new Error("candidate load failed");
        const data = (await response.json()) as { candidates: JourneyCandidateDto[] };
        setCandidates(data.candidates);
        setCandidateId((current) =>
          data.candidates.some((candidate) => candidate.entityId === current)
            ? current
            : (data.candidates[0]?.entityId ?? "")
        );
        setCandidateStatus("ready");
      } catch {
        setCandidateStatus("error");
        setCandidates([]);
        setCandidateId("");
      }
    },
    [snapshot.workspaceId]
  );

  useEffect(() => {
    if (!selectedPath?.canEdit || selectedPath.archivedAt) return;
    const timer = setTimeout(() => {
      void loadCandidates(candidateType, candidateQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [candidateType, candidateQuery, loadCandidates, selectedPath?.canEdit, selectedPath?.archivedAt]);

  const applySnapshot = useCallback(
    (next: JourneySnapshotDto, preferredPathId?: string | null) => {
      setSnapshot(next);
      setSelectedPathId((current) => {
        const wanted = preferredPathId === undefined ? current : preferredPathId;
        if (wanted && next.paths.some((path) => path.id === wanted)) return wanted;
        return (
          next.paths.find((path) => path.isOwner && !path.archivedAt)?.id ??
          next.paths[0]?.id ??
          null
        );
      });
      setSelectedNodeId((current) => {
        if (!current) return null;
        return next.paths.some((path) => path.nodes.some((node) => node.id === current))
          ? current
          : null;
      });
    },
    []
  );

  const refresh = useCallback(
    async (options: { includeArchived?: boolean; preferredPathId?: string | null } = {}) => {
      const includeArchived = options.includeArchived ?? showArchived;
      const params = new URLSearchParams({
        includeArchived: includeArchived ? "true" : "false"
      });
      if (snapshot.journey?.id) params.set("journeyId", snapshot.journey.id);
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey?${params.toString()}`
      );
      if (!response.ok) throw new Error("journey refresh failed");
      const next = (await response.json()) as JourneySnapshotDto;
      applySnapshot(next, options.preferredPathId);
      return next;
    },
    [applySnapshot, showArchived, snapshot.journey?.id, snapshot.workspaceId]
  );

  const applyPathPage = useCallback((page: JourneyPathDto, append: boolean) => {
    setSnapshot((current) => ({
      ...current,
      paths: current.paths.map((path) => {
        if (path.id !== page.id) return path;
        const nodes = append
          ? [
              ...path.nodes,
              ...page.nodes.filter(
                (candidate) => !path.nodes.some((existing) => existing.id === candidate.id)
              )
            ]
          : page.nodes;
        return { ...path, ...page, nodes, nodeCount: nodes.length };
      })
    }));
  }, []);

  const focusEntity = useCallback(
    async (input: {
      pathId: string;
      entityType: JourneyEntityTypeValue;
      entityId: string;
    }) => {
      setError(null);
      const params = new URLSearchParams({
        limit: String(JOURNEY_CLIENT_PAGE_SIZE),
        entityType: input.entityType,
        entityId: input.entityId
      });
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(input.pathId)}/nodes?${params.toString()}`
      );
      if (!response.ok) {
        setError(t("selectionNotFound"));
        return;
      }
      const data = (await response.json()) as {
        path: JourneyPathDto;
        focusFound: boolean;
      };
      if (!data.focusFound) {
        setError(t("selectionNotFound"));
        return;
      }
      applyPathPage(data.path, false);
      setSelectedPathId(data.path.id);
      setView("path");
      const node = data.path.nodes.find(
        (candidate) =>
          candidate.entityType === input.entityType &&
          candidate.entityId === input.entityId
      );
      setSelectedNodeId(node?.id ?? null);
    },
    [applyPathPage, snapshot.workspaceId, t]
  );

  const applyUrlSelection = useCallback(
    (selection: JourneyUrlSelection, nextSnapshot: JourneySnapshotDto) => {
      const pathId =
        selection.pathId &&
        nextSnapshot.paths.some((path) => path.id === selection.pathId)
          ? selection.pathId
          : null;
      if (pathId) setSelectedPathId(pathId);
      setView(selection.view);

      const findNode = () => {
        for (const path of nextSnapshot.paths) {
          if (pathId && path.id !== pathId) continue;
          const node = selection.nodeId
            ? path.nodes.find((candidate) => candidate.id === selection.nodeId)
            : selection.entityType && selection.entityId
              ? path.nodes.find(
                  (candidate) =>
                    candidate.entityType === selection.entityType &&
                    candidate.entityId === selection.entityId
                )
              : undefined;
          if (node) return { path, node };
        }
        return null;
      };
      const found = findNode();
      if (found) {
        setSelectedPathId(found.path.id);
        setSelectedNodeId(found.node.id);
        return;
      }
      setSelectedNodeId(null);
      if (selection.entityType && selection.entityId && selection.pathId) {
        void focusEntity({
          pathId: selection.pathId,
          entityType: selection.entityType,
          entityId: selection.entityId
        });
      }
    },
    [focusEntity]
  );

  // Apply a deep link once after hydration. The server snapshot contains only
  // the first bounded page per path; an entity beyond that page is resolved by
  // the focus endpoint.
  useEffect(() => {
    if (initialSelectionRef.current) return;
    initialSelectionRef.current = true;
    const selection = readJourneySelection();
    if (selection.includeArchived) {
      setShowArchived(true);
      void (async () => {
        try {
          const next = await refresh({
            includeArchived: true,
            preferredPathId: selection.pathId
          });
          applyUrlSelection(selection, next);
        } catch {
          setError(t("actionError"));
        } finally {
          setUrlSyncReady(true);
        }
      })();
      return;
    }
    applyUrlSelection(selection, snapshot);
    setUrlSyncReady(true);
    // Intentionally run once with the server snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the selection deep-linkable without triggering a server navigation on
  // every click. replaceState is enough for stable links and shareability.
  useEffect(() => {
    if (!urlSyncReady) return;
    const params = new URLSearchParams();
    if (selectedPathId) params.set("path", selectedPathId);
    const selectedNode = selectedNodeId
      ? allNodes.find((entry) => entry.node.id === selectedNodeId)?.node
      : null;
    if (selectedNode) {
      params.set("entityType", selectedNode.entityType);
      params.set("entityId", selectedNode.entityId);
    }
    if (view === "team") params.set("view", "team");
    if (showArchived) params.set("includeArchived", "1");
    const query = params.toString();
    const next = `${window.location.pathname}${query ? `?${query}` : ""}`;
    const current = `${window.location.pathname}${window.location.search}`;
    if (next !== current) {
      window.history.replaceState(null, "", next);
    }
  }, [allNodes, selectedNodeId, selectedPathId, showArchived, urlSyncReady, view]);

  useEffect(() => {
    if (!urlSyncReady) return;
    const handlePopState = () => {
      const selection = readJourneySelection();
      if (selection.includeArchived !== showArchived) {
        setShowArchived(selection.includeArchived);
        void refresh({ includeArchived: selection.includeArchived }).catch(() => {
          setError(t("actionError"));
        });
      }
      applyUrlSelection(selection, snapshot);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [applyUrlSelection, refresh, showArchived, snapshot, t, urlSyncReady]);

  const handleLoadMore = useCallback(
    async (pathId: string) => {
      const path = snapshot.paths.find((candidate) => candidate.id === pathId);
      if (!path?.nextNodeCursor) return;
      setBusy(`more:${pathId}`);
      setError(null);
      try {
        const params = new URLSearchParams({
          limit: String(JOURNEY_CLIENT_PAGE_SIZE),
          cursor: path.nextNodeCursor
        });
        const response = await fetch(
          `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(pathId)}/nodes?${params.toString()}`
        );
        if (!response.ok) throw new Error("load more failed");
        const data = (await response.json()) as { path: JourneyPathDto };
        applyPathPage(data.path, true);
      } catch {
        setError(t("actionError"));
      } finally {
        setBusy(null);
      }
    },
    [applyPathPage, snapshot.paths, snapshot.workspaceId, t]
  );

  async function runAction(key: string, action: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch {
      setError(t("actionError"));
    } finally {
      setBusy(null);
    }
  }

  async function handleCreatePath(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newPathName.trim();
    if (!name) return;
    await runAction("create-path", async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            ...(snapshot.journey?.id ? { journeyId: snapshot.journey.id } : {})
          })
        }
      );
      if (!response.ok) throw new Error("create path failed");
      const data = (await response.json()) as { path: { id: string } };
      setNewPathName("");
      setView("path");
      await refresh({ preferredPathId: data.path.id });
    });
  }

  async function handleAddNode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPath || !candidateId) return;
    await runAction("add-node", async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(selectedPath.id)}/nodes`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ entityType: candidateType, entityId: candidateId })
        }
      );
      if (!response.ok) throw new Error("add node failed");
      await focusEntity({
        pathId: selectedPath.id,
        entityType: candidateType,
        entityId: candidateId
      });
    });
  }

  async function handleStatusChange(node: JourneyNodeDto, status: JourneyNodeStatusValue) {
    await runAction(`status:${node.id}`, async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(node.pathId)}/nodes/${encodeURIComponent(node.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status })
        }
      );
      if (!response.ok) throw new Error("status update failed");
      await focusEntity({
        pathId: node.pathId,
        entityType: node.entityType,
        entityId: node.entityId
      });
    });
  }

  async function handleMove(node: JourneyNodeDto, direction: "up" | "down") {
    await runAction(`move:${node.id}`, async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(node.pathId)}/nodes/${encodeURIComponent(node.id)}/move`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ direction })
        }
      );
      if (!response.ok) throw new Error("move failed");
      await focusEntity({
        pathId: node.pathId,
        entityType: node.entityType,
        entityId: node.entityId
      });
    });
  }

  async function handleRemove(node: JourneyNodeDto) {
    await runAction(`remove:${node.id}`, async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(node.pathId)}/nodes/${encodeURIComponent(node.id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error("remove failed");
      setSelectedNodeId((current) => (current === node.id ? null : current));
      await refresh({ preferredPathId: node.pathId });
    });
  }

  async function handleArchive(pathId: string, archived: boolean) {
    await runAction(`archive:${pathId}`, async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(pathId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ archived })
        }
      );
      if (!response.ok) throw new Error("archive failed");
      await refresh({ preferredPathId: archived ? null : pathId });
    });
  }

  async function handleUpdatePath(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPath) return;
    const name = pathName.trim();
    if (!name) return;
    setPathEditError(null);
    await runAction(`edit-path:${selectedPath.id}`, async () => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(snapshot.workspaceId)}/journey/paths/${encodeURIComponent(selectedPath.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, colorKey: pathColorKey })
        }
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setPathEditError(body?.error ?? t("pathUpdateError"));
        throw new Error("update path failed");
      }
      setEditingPath(false);
      await refresh({ preferredPathId: selectedPath.id });
    });
  }

  function handleShowArchived(checked: boolean) {
    setShowArchived(checked);
    void runAction("show-archived", async () => {
      await refresh({ includeArchived: checked });
    });
  }

  function selectNode(node: JourneyNodeDto) {
    setSelectedNodeId(node.id);
    setSelectedPathId(node.pathId);
    setView("path");
  }

  const canWrite = snapshot.workspaceWritable;

  return (
    <div className="space-y-4">
      {!snapshot.workspaceWritable ? (
        <div className="rounded border border-border bg-surface px-4 py-3 text-sm text-muted">
          {t("archivedWorkspace")}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="rounded border border-danger-border bg-danger-surface px-4 py-3 text-sm text-danger-deep">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[250px_minmax(0,1fr)_320px]">
        <aside aria-label={t("pathsLabel")} className="space-y-3 rounded border border-border bg-white p-3 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{t("pathsHeading")}</h2>
            <label className="flex items-center gap-1 text-xs text-muted">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(event) => handleShowArchived(event.target.checked)}
              />
              {t("showArchived")}
            </label>
          </div>

          {canWrite ? (
            <form className="flex gap-2" onSubmit={handleCreatePath}>
              <label className="sr-only" htmlFor="journey-new-path">{t("newPathLabel")}</label>
              <input
                id="journey-new-path"
                className="min-w-0 flex-1 rounded-md border border-control px-2.5 py-1.5 text-sm"
                maxLength={120}
                placeholder={t("newPathPlaceholder")}
                value={newPathName}
                onChange={(event) => setNewPathName(event.target.value)}
              />
              <button
                className="whitespace-nowrap rounded-md bg-accent px-2.5 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                disabled={busy !== null || newPathName.trim().length === 0}
                type="submit"
              >
                {t("createPath")}
              </button>
            </form>
          ) : null}

          {snapshot.paths.length === 0 ? (
            <p className="text-sm text-muted">{t("pathsEmpty")}</p>
          ) : (
            <ul className="space-y-1.5">
              {snapshot.paths.map((path) => {
                const selected = path.id === selectedPathId && view === "path";
                return (
                  <li key={path.id}>
                    <button
                      aria-pressed={selected}
                      data-testid="journey-path"
                      data-path-id={path.id}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? "border-accent bg-accent/5"
                          : "border-transparent hover:bg-surface"
                      }`}
                      onClick={() => {
                        setSelectedPathId(path.id);
                        setView("path");
                        setSelectedNodeId(null);
                      }}
                      type="button"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: pathColor(path.colorKey) }}
                        />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{path.name}</span>
                        {path.archivedAt ? (
                          <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                            {t("archivedBadge")}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block pl-[18px] text-xs text-muted">
                        {path.isOwner ? t("you") : path.owner.name} ·{" "}
                        {t("nodeCount", { count: path.nodeCount })}
                        {path.hasMoreNodes ? "+" : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {allNodes.length > 0 ? (
            <button
              aria-pressed={view === "team"}
              data-testid="journey-team-lens"
              className={`w-full rounded-md border px-2.5 py-2 text-left text-sm ${
                view === "team" ? "border-accent bg-accent/5 font-medium" : "border-border hover:bg-surface"
              }`}
              onClick={() => {
                setView("team");
                setSelectedNodeId(null);
              }}
              type="button"
            >
              {t("teamLens")}
              <span className="mt-0.5 block text-xs text-muted">
                {t("teamLensDescription", { count: teamNodes.length })}
              </span>
            </button>
          ) : null}
        </aside>

        <section className="min-w-0 space-y-3 rounded border border-border bg-white p-4 shadow-card">
          {view === "path" && selectedPath ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: pathColor(selectedPath.colorKey) }}
                    />
                    <h2 className="truncate text-lg font-semibold">{selectedPath.name}</h2>
                    {selectedPath.archivedAt ? (
                      <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                        {t("archivedBadge")}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {selectedPath.isOwner ? t("yourPath") : t("ownedBy", { name: selectedPath.owner.name })}
                    {" · "}
                    {t("nodeCount", { count: selectedPath.nodeCount })}
                    {selectedPath.hasMoreNodes ? "+" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2" aria-label={t("pathActionsLabel")}>
                  {selectedPath.canEdit && !selectedPath.archivedAt ? (
                    <button
                      className="rounded-md border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-surface"
                      data-testid="journey-path-edit-trigger"
                      disabled={busy !== null}
                      onClick={() => {
                        setEditingPath((value) => !value);
                        setPathName(selectedPath.name);
                        setPathColorKey(selectedPath.colorKey);
                        setPathEditError(null);
                      }}
                      type="button"
                    >
                      {t("editPath")}
                    </button>
                  ) : null}
                  {selectedPath.canEdit ? (
                    <button
                      className="rounded-md border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-surface"
                      data-testid="journey-path-archive-toggle"
                      disabled={busy !== null}
                      onClick={() =>
                        void handleArchive(selectedPath.id, selectedPath.archivedAt === null)
                      }
                      type="button"
                    >
                      {selectedPath.archivedAt ? t("restorePath") : t("archivePath")}
                    </button>
                  ) : null}
                </div>
              </div>

              {editingPath && selectedPath.canEdit && !selectedPath.archivedAt ? (
                <form
                  className="grid gap-2 rounded border border-accent/30 bg-surface p-2.5 sm:grid-cols-[minmax(0,1fr)_170px_auto]"
                  data-testid="journey-path-edit-form"
                  onSubmit={(event) => void handleUpdatePath(event)}
                >
                  <label className="grid gap-1 text-[11px] text-muted">
                    <span className="font-medium">{t("pathNameLabel")}</span>
                    <input
                      className="w-full min-w-0 rounded-md border border-control bg-white px-2 py-1.5 text-sm text-ink"
                      data-testid="journey-path-edit-name"
                      maxLength={120}
                      onChange={(event) => setPathName(event.target.value)}
                      value={pathName}
                    />
                  </label>
                  <label className="grid gap-1 text-[11px] text-muted">
                    <span className="font-medium">{t("pathColorLabel")}</span>
                    <select
                      className="w-full min-w-0 rounded-md border border-control bg-white px-2 py-1.5 text-sm text-ink"
                      data-testid="journey-path-edit-color"
                      onChange={(event) => setPathColorKey(event.target.value as JourneyColorKeyValue)}
                      value={pathColorKey}
                    >
                      {JOURNEY_COLOR_KEYS.map((key) => (
                        <option key={key} value={key}>{tColor(key)}</option>
                      ))}
                    </select>
                  </label>
                  <div className="flex flex-wrap items-end gap-2">
                    <button
                      className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                      data-testid="journey-path-edit-submit"
                      disabled={busy !== null || pathName.trim().length === 0}
                      type="submit"
                    >
                      {busy === `edit-path:${selectedPath.id}` ? t("savingPath") : t("savePath")}
                    </button>
                    <button
                      className="rounded-md border border-border px-2.5 py-1.5 text-sm text-muted hover:bg-raised/60"
                      onClick={() => setEditingPath(false)}
                      type="button"
                    >
                      {t("cancel")}
                    </button>
                  </div>
                  {pathEditError ? (
                    <p className="text-xs text-danger sm:col-span-3" role="alert">{pathEditError}</p>
                  ) : null}
                </form>
              ) : null}

              {selectedPath.canEdit && !selectedPath.archivedAt ? (
                <form className="space-y-2 rounded border border-border bg-surface p-2.5" onSubmit={handleAddNode}>
                  <div className="flex flex-wrap gap-2">
                    <label className="sr-only" htmlFor="journey-node-type">{t("nodeType")}</label>
                    <select
                      id="journey-node-type"
                      className="rounded-md border border-control bg-white px-2 py-1.5 text-sm"
                      value={candidateType}
                      onChange={(event) =>
                        setCandidateType(event.target.value as JourneyEntityTypeValue)
                      }
                    >
                      {JOURNEY_ENTITY_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {tType(type)}
                        </option>
                      ))}
                    </select>
                    <label className="sr-only" htmlFor="journey-node-search">{t("searchCandidates")}</label>
                    <input
                      id="journey-node-search"
                      className="min-w-0 flex-1 rounded-md border border-control bg-white px-2 py-1.5 text-sm"
                      placeholder={t("searchCandidates")}
                      value={candidateQuery}
                      onChange={(event) => setCandidateQuery(event.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <label className="sr-only" htmlFor="journey-node-candidate">{t("chooseResource")}</label>
                    <select
                      id="journey-node-candidate"
                      className="min-w-0 flex-1 rounded-md border border-control bg-white px-2 py-1.5 text-sm"
                      disabled={candidateStatus !== "ready" || candidates.length === 0}
                      value={candidateId}
                      onChange={(event) => setCandidateId(event.target.value)}
                    >
                      {candidateStatus === "loading" ? <option>{t("loadingCandidates")}</option> : null}
                      {candidateStatus === "error" ? <option>{t("candidatesError")}</option> : null}
                      {candidateStatus === "ready" && candidates.length === 0 ? (
                        <option value="">{t("noCandidates")}</option>
                      ) : null}
                      {candidateStatus === "ready"
                        ? candidates.map((candidate) => (
                            <option key={candidate.entityId} value={candidate.entityId}>
                              {candidate.title}
                              {candidate.subtitle ? ` — ${candidate.subtitle}` : ""}
                            </option>
                          ))
                        : null}
                    </select>
                    <button
                      className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                      disabled={busy !== null || !candidateId}
                      type="submit"
                    >
                      {t("addNode")}
                    </button>
                  </div>
                </form>
              ) : null}

              <JourneyTimeline
                nodes={selectedPath.nodes}
                selectedNodeId={selectedNodeId}
                onSelect={selectNode}
                tType={tType}
                tStatus={tStatus}
                tEmpty={t("nodesEmpty")}
              />
              {selectedPath.hasMoreNodes ? (
                <button
                  className="w-full rounded-md border border-border px-3 py-2 text-sm text-muted hover:bg-surface disabled:opacity-50"
                  data-testid="journey-load-more"
                  disabled={busy !== null}
                  onClick={() => void handleLoadMore(selectedPath.id)}
                  type="button"
                >
                  {busy === `more:${selectedPath.id}`
                    ? t("loadingMoreNodes")
                    : t("loadMoreNodes")}
                </button>
              ) : null}
            </>
          ) : null}

          {view === "team" ? (
            <>
              <div>
                <h2 className="text-lg font-semibold">{t("teamLensHeading")}</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {t("teamLensHeadingDescription")}
                </p>
                {snapshot.paths.some((path) => path.hasMoreNodes) ? (
                  <p className="mt-1 text-xs text-muted">{t("teamLensTruncated")}</p>
                ) : null}
              </div>
              {teamNodes.length === 0 ? (
                <p className="text-sm text-muted">{t("nodesEmpty")}</p>
              ) : (
                <JourneyTimeline
                  nodes={teamNodes}
                  selectedNodeId={selectedNodeId}
                  onSelect={selectNode}
                  tType={tType}
                  tStatus={tStatus}
                  tEmpty={t("nodesEmpty")}
                  team
                />
              )}
            </>
          ) : null}

          {view === "path" && !selectedPath ? (
            <div className="rounded border border-dashed border-border p-8 text-center">
              <h2 className="text-base font-semibold">{t("noPathSelected")}</h2>
              <p className="mt-1 text-sm text-muted">{t("noPathSelectedDescription")}</p>
            </div>
          ) : null}
        </section>

        <aside aria-label={t("inspectorLabel")} data-testid="journey-inspector" className="rounded border border-border bg-white p-4 shadow-card">
          <h2 className="text-sm font-semibold">{t("inspectorHeading")}</h2>
          {!selectedEntry ? (
            <p className="mt-2 text-sm text-muted">{t("inspectorEmpty")}</p>
          ) : (
            <div className="mt-2 space-y-3">
              <div>
                <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted">
                  {tType(selectedEntry.node.entityType)}
                </span>
                <h3 className="mt-1 text-base font-semibold">{selectedEntry.node.target.title}</h3>
                {selectedEntry.node.target.entityType === "TOPIC" &&
                selectedEntry.node.target.description ? (
                  <p className="mt-1 text-sm text-muted">{selectedEntry.node.target.description}</p>
                ) : null}
                <Link
                  className="mt-1 inline-block text-xs font-medium text-accent underline underline-offset-2"
                  href={selectedEntry.node.target.href}
                >
                  {t("openCanonical")}
                </Link>
              </div>

              <div className="flex items-center justify-between gap-2 rounded bg-surface px-2.5 py-2">
                <span className="text-xs text-muted">{t("nodeStatusLabel")}</span>
                {selectedEntry.path.canEdit && !selectedEntry.path.archivedAt ? (
                  <select
                    aria-label={t("nodeStatusLabel")}
                    className="rounded border border-control bg-white px-1.5 py-1 text-xs"
                    disabled={busy !== null}
                    value={selectedEntry.node.status}
                    onChange={(event) => {
                      if (!isJourneyNodeStatus(event.target.value)) return;
                      void handleStatusChange(selectedEntry.node, event.target.value);
                    }}
                  >
                    {JOURNEY_NODE_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {tStatus(status)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs font-medium">{tStatus(selectedEntry.node.status)}</span>
                )}
              </div>

              <dl className="space-y-1.5 text-xs">
                {targetMetadata(
                  selectedEntry.node.target,
                  {
                    authors: t("metaAuthors"),
                    source: t("metaSource"),
                    doi: t("metaDoi"),
                    assignee: t("metaAssignee"),
                    due: t("metaDue"),
                    priority: t("metaPriority"),
                    author: t("metaAuthor"),
                    visibility: t("metaVisibility"),
                    paper: t("metaPaper"),
                    provenance: t("metaProvenance"),
                    status: t("metaStatus")
                  },
                  tTaskStatus,
                  tPriority,
                  tOutputStatus,
                  tProvenance,
                  (value) => tVisibility(value === "PERSONAL" ? "personal" : "workspace")
                ).map((row) => (
                  <div className="flex gap-2" key={row.label}>
                    <dt className="w-20 shrink-0 text-muted">{row.label}</dt>
                    <dd className="min-w-0">{row.value}</dd>
                  </div>
                ))}
                {selectedEntry.node.target.entityType === "TASK" &&
                selectedEntry.node.target.dueAt ? (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-muted">{t("metaDue")}</dt>
                    <dd>{formatDate(selectedEntry.node.target.dueAt, locale)}</dd>
                  </div>
                ) : null}
              </dl>

              <div>
                <h4 className="text-xs font-semibold text-muted">{t("participantsHeading")}</h4>
                <ul className="mt-1 space-y-1">
                  {selectedEntry.node.participants.map((participant) => (
                    <li className="flex items-center gap-1.5 text-xs" key={participant.pathId}>
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: pathColor(participant.colorKey) }}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {participant.pathName} · {participant.ownerName}
                      </span>
                      <span className="text-muted">{tStatus(participant.nodeStatus)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {selectedEntry.path.canEdit && !selectedEntry.path.archivedAt ? (
                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  <button
                    className="rounded border border-border px-2 py-1 text-xs hover:bg-surface disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={() => void handleMove(selectedEntry.node, "up")}
                    type="button"
                  >
                    {t("moveUp")}
                  </button>
                  <button
                    className="rounded border border-border px-2 py-1 text-xs hover:bg-surface disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={() => void handleMove(selectedEntry.node, "down")}
                    type="button"
                  >
                    {t("moveDown")}
                  </button>
                  <button
                    className="rounded border border-danger-border px-2 py-1 text-xs text-danger-deep hover:bg-danger-surface disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={() => void handleRemove(selectedEntry.node)}
                    type="button"
                  >
                    {t("removeNode")}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function JourneyTimeline({
  nodes,
  selectedNodeId,
  onSelect,
  tType,
  tStatus,
  tEmpty,
  team = false
}: {
  nodes: JourneyNodeDto[];
  selectedNodeId: string | null;
  onSelect: (node: JourneyNodeDto) => void;
  tType: (type: JourneyEntityTypeValue) => string;
  tStatus: (status: JourneyNodeStatusValue) => string;
  tEmpty: string;
  team?: boolean;
}) {
  if (nodes.length === 0) {
    return (
      <div className="rounded border border-dashed border-border p-8 text-center text-sm text-muted">
        {tEmpty}
      </div>
    );
  }

  return (
    <ol className="relative space-y-2 border-l border-border pl-5">
      {nodes.map((node, index) => {
        const selected = node.id === selectedNodeId;
        return (
          <li className="relative" key={node.id}>
            <span
              aria-hidden="true"
              className="absolute -left-[26px] top-4 h-2.5 w-2.5 rounded-full border-2 border-raised"
              style={{ backgroundColor: pathColor(node.participants[0]?.colorKey ?? "slate") }}
            />
            <button
              aria-pressed={selected}
              data-testid="journey-node"
              data-node-id={node.id}
              data-entity-type={node.entityType}
              data-entity-id={node.entityId}
              className={`w-full rounded border px-3 py-2.5 text-left transition-colors ${
                selected ? "border-accent bg-accent/5" : "border-border bg-white hover:bg-surface"
              }`}
              onClick={() => onSelect(node)}
              type="button"
            >
              <span className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 items-center justify-center rounded bg-surface text-xs text-muted"
                >
                  {TYPE_GLYPHS[node.entityType]}
                </span>
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
                  {tType(node.entityType)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{node.target.title}</span>
                <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                  {tStatus(node.status)}
                </span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-1.5 pl-8 text-[11px] text-muted">
                {team ? null : <span>{index + 1}</span>}
                {node.participants.length > 1 ? (
                  <span>
                    {node.participants
                      .map((participant) => participant.ownerName)
                      .slice(0, 4)
                      .join(", ")}
                    {node.participants.length > 4
                      ? ` +${node.participants.length - 4}`
                      : ""}
                  </span>
                ) : (
                  <span>{node.participants[0]?.pathName ?? node.target.entityType}</span>
                )}
                {node.participants.length > 1 ? (
                  <span className="flex items-center gap-0.5">
                    {node.participants.slice(0, 8).map((participant) => (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        key={participant.pathId}
                        style={{ backgroundColor: pathColor(participant.colorKey) }}
                      />
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
