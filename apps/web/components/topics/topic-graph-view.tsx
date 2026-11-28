"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  TOPIC_RELATION_TYPES,
  type TopicRelationType
} from "@paper-viewer/core/topic-graph";
import type {
  TopicDto,
  TopicGraphDto,
  TopicRelationDto
} from "@paper-viewer/db/topic-graph";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import { sendTopicJson } from "@/lib/topic-client";
import {
  MAX_TOPIC_GRAPH_DEPTH,
  MAX_TOPIC_GRAPH_NODE_LIMIT,
  MIN_TOPIC_GRAPH_NODE_LIMIT,
  buildRelationUpdateDraft,
  buildTopicGraphHref,
  buildTopicHierarchyHref,
  graphNeighborIds,
  readTopicApiFailure,
  relativeRelationDirection,
  topicErrorKey,
  topicPathLabel,
  type RelationDirectionChoice
} from "@/lib/topic-ui";
import {
  canCreateTopicRelation as canCreateRelation,
  canModifyTopicRelation as canModifyRelation,
  type WorkspaceRole
} from "@paper-viewer/core/permissions";
import { TopicGraphCanvas } from "./topic-graph-canvas";

function errorText(t: (key: string) => string, failure: { code?: string; status: number }): string {
  return t(topicErrorKey(failure.code, failure.status));
}

function RelationRow({
  workspaceId,
  relation,
  selectedTopicId,
  role,
  currentUserId,
  writable,
  onChanged
}: {
  workspaceId: string;
  relation: TopicRelationDto;
  selectedTopicId: string;
  role: WorkspaceRole;
  currentUserId: string;
  writable: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("topics");
  const [nextType, setNextType] = useState<TopicRelationType>(relation.type);
  const [direction, setDirection] = useState<RelationDirectionChoice | "">("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const canModify =
    writable && canModifyRelation(role, relation.createdById === currentUserId);
  const directionKind = relativeRelationDirection(relation, selectedTopicId);
  const other =
    relation.sourceTopicId === selectedTopicId ? relation.targetTopic : relation.sourceTopic;
  const draft = buildRelationUpdateDraft({
    current: relation,
    nextType,
    ...(direction === "" ? {} : { direction })
  });
  const typeChanged = nextType !== relation.type;
  const needsDirection = relation.type === "RELATED_TO" && nextType === "PREREQUISITE_OF";

  async function update() {
    if (!draft.ok) {
      setError(t("errorDirectionRequired"));
      return;
    }
    setBusy(true);
    setError("");
    const result = await sendTopicJson<{ relation: TopicRelationDto }>(
      `/api/w/${workspaceId}/topic-relations/${relation.id}`,
      "PATCH",
      draft.body
    );
    if (!result.ok) {
      setError(errorText(t, result.failure));
      setBusy(false);
      return;
    }
    toast.success(t("relationshipUpdated"));
    setBusy(false);
    onChanged();
  }

  async function remove() {
    setBusy(true);
    setError("");
    const result = await sendTopicJson<{ ok: boolean }>(
      `/api/w/${workspaceId}/topic-relations/${relation.id}`,
      "DELETE"
    );
    if (!result.ok) {
      setConfirming(false);
      setError(errorText(t, result.failure));
      setBusy(false);
      return;
    }
    toast.success(t("relationshipDeleted"));
    setBusy(false);
    setConfirming(false);
    onChanged();
  }

  return (
    <li data-relation-id={relation.id} className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
          {relation.type === "RELATED_TO"
            ? t("relationTypeRelated")
            : t("relationTypePrerequisite")}
        </span>
        <span className="text-xs text-muted">
          {directionKind === "symmetric"
            ? t("relationSymmetric")
            : directionKind === "outgoing"
              ? t("relationOutgoing")
              : t("relationIncoming")}
        </span>
        <Link
          className="text-sm text-accent hover:underline"
          href={buildTopicHierarchyHref({ topicId: other.id })}
        >
          {other.name}
        </Link>
        <span aria-hidden="true" className="text-muted">
          {directionKind === "symmetric" ? "↔" : directionKind === "outgoing" ? "→" : "←"}
        </span>
      </div>

      {canModify ? (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="mb-1 block text-[11px] text-muted" htmlFor={`relation-type-${relation.id}`}>
              {t("relationshipChangeType")}
            </label>
            <select
              id={`relation-type-${relation.id}`}
              value={nextType}
              onChange={(event) => {
                setNextType(event.target.value as TopicRelationType);
                setDirection("");
                setError("");
              }}
              className="rounded border border-control bg-white px-2 py-1 text-xs"
            >
              {TOPIC_RELATION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type === "RELATED_TO" ? t("relationTypeRelated") : t("relationTypePrerequisite")}
                </option>
              ))}
            </select>
          </div>
          {typeChanged ? (
            <button
              type="button"
              data-testid="relation-update"
              disabled={busy || !draft.ok}
              onClick={() => void update()}
              className="rounded bg-accent px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
            >
              {busy ? t("relationshipUpdating") : t("relationshipUpdate")}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="relation-delete"
            disabled={busy}
            onClick={() => setConfirming(true)}
            className="rounded border border-danger-border px-2.5 py-1 text-xs text-danger disabled:opacity-50"
          >
            {t("relationshipDelete")}
          </button>
        </div>
      ) : null}

      {canModify && typeChanged && needsDirection ? (
        <fieldset className="rounded border border-border bg-surface/50 p-2">
          <legend className="px-1 text-xs font-medium">{t("relationshipDirection")}</legend>
          <p className="mb-2 text-[11px] text-muted">{t("relationshipDirectionHelp")}</p>
          <div className="space-y-1">
            {(["forward", "reverse"] as const).map((choice) => {
              const source = choice === "forward" ? relation.sourceTopic : relation.targetTopic;
              const target = choice === "forward" ? relation.targetTopic : relation.sourceTopic;
              return (
                <label key={choice} className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="radio"
                    name={`direction-${relation.id}`}
                    value={choice}
                    checked={direction === choice}
                    onChange={() => setDirection(choice)}
                  />
                  <span>
                    {t("relationshipDirectionOption", {
                      source: source.name,
                      target: target.name
                    })}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="mt-1 text-[11px] text-muted">{t("relationshipNoDirection")}</p>
        </fieldset>
      ) : null}

      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}

      <ConfirmDialog
        open={confirming}
        message={t("relationshipDeleteConfirm")}
        confirmLabel={t("relationshipDelete")}
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirming(false);
        }}
        onConfirm={() => void remove()}
      />
    </li>
  );
}

export function TopicGraphView({
  workspaceId,
  role,
  writable,
  currentUserId,
  topics,
  graph,
  rootTopicId,
  types,
  depth,
  nodeLimit,
  loadError
}: {
  workspaceId: string;
  role: WorkspaceRole;
  writable: boolean;
  currentUserId: string;
  topics: TopicDto[];
  graph: TopicGraphDto | null;
  rootTopicId: string | null;
  types: TopicRelationType[];
  depth: number;
  nodeLimit: number;
  loadError?: string;
}) {
  const t = useTranslations("topics");
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(rootTopicId);
  const [relations, setRelations] = useState<TopicRelationDto[]>([]);
  const [relationsLoading, setRelationsLoading] = useState(false);
  const [relationError, setRelationError] = useState("");
  const [controlRoot, setControlRoot] = useState(rootTopicId ?? "");
  const [controlTypes, setControlTypes] = useState<TopicRelationType[]>(types);
  const [controlDepth, setControlDepth] = useState(String(depth));
  const [controlLimit, setControlLimit] = useState(String(nodeLimit));
  const [createSource, setCreateSource] = useState(rootTopicId ?? topics[0]?.id ?? "");
  const [createTarget, setCreateTarget] = useState(
    topics.find((topic) => topic.id !== rootTopicId)?.id ?? ""
  );
  const [createType, setCreateType] = useState<TopicRelationType>("RELATED_TO");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");

  useEffect(() => {
    setControlRoot(rootTopicId ?? "");
    setControlTypes(types);
    setControlDepth(String(depth));
    setControlLimit(String(nodeLimit));
  }, [rootTopicId, types, depth, nodeLimit]);

  useEffect(() => {
    setSelectedId((current) => {
      if (!graph) return null;
      if (current && graph.nodes.some((node) => node.id === current)) return current;
      return graph.rootTopicId;
    });
  }, [graph]);

  useEffect(() => {
    if (!createSource && rootTopicId) setCreateSource(rootTopicId);
  }, [createSource, rootTopicId]);

  useEffect(() => {
    if (!createTarget || createTarget === createSource) {
      const next = topics.find((topic) => topic.id !== createSource)?.id;
      if (next) setCreateTarget(next);
    }
  }, [createSource, createTarget, topics]);

  const loadRelations = useCallback(
    async (topicIdArg?: string) => {
      const topicId = topicIdArg ?? selectedId;
      if (!topicId) {
        setRelations([]);
        return;
      }
      setRelationsLoading(true);
      setRelationError("");
      try {
        const response = await fetch(
          `/api/w/${workspaceId}/topic-relations?topicId=${encodeURIComponent(topicId)}&direction=both&limit=500`
        );
        if (!response.ok) {
          const failure = await readTopicApiFailure(response, t("errorGeneric"));
          setRelationError(t(topicErrorKey(failure.code, failure.status)));
          setRelations([]);
          return;
        }
        const data = (await response.json()) as { relations: TopicRelationDto[] };
        setRelations(data.relations);
      } catch {
        setRelationError(t("errorGeneric"));
        setRelations([]);
      } finally {
        setRelationsLoading(false);
      }
    },
    [selectedId, t, workspaceId]
  );

  useEffect(() => {
    void loadRelations();
  }, [loadRelations]);

  const selectedNode = graph?.nodes.find((node) => node.id === selectedId) ?? null;
  const neighborCount = selectedNode && graph ? graphNeighborIds(graph, selectedNode.id).size : 0;
  const selectedPath = selectedNode ? topicPathLabel(topics, selectedNode.id) : "";
  const canCreate = writable && canCreateRelation(role) && topics.length >= 2;

  if (!graph) {
    return (
      <section className="rounded border border-border bg-white px-4 py-8 text-center shadow-card">
        <p className="font-medium text-ink">
          {loadError ? t("loadError") : t("emptyGraphTitle")}
        </p>
        {loadError ? null : <p className="mt-1 text-sm text-muted">{t("emptyGraphBody")}</p>}
        <Link href={buildTopicHierarchyHref({})} className="mt-3 inline-block text-sm text-accent hover:underline">
          {t("openHierarchy")}
        </Link>
      </section>
    );
  }

  function applyControls(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controlTypes.length === 0) return;
    const parsedDepth = Number(controlDepth);
    const parsedLimit = Number(controlLimit);
    router.push(
      buildTopicGraphHref({
        rootId: controlRoot || null,
        types: controlTypes,
        depth: Number.isFinite(parsedDepth) ? parsedDepth : depth,
        nodeLimit: Number.isFinite(parsedLimit) ? parsedLimit : nodeLimit
      })
    );
  }

  function toggleType(type: TopicRelationType) {
    setControlTypes((current) => {
      if (current.includes(type)) {
        return current.length === 1 ? current : current.filter((entry) => entry !== type);
      }
      return [...current, type];
    });
  }

  async function createRelationship(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!createSource || !createTarget) {
      setCreateError(t("errorEndpointNotFound"));
      return;
    }
    if (createSource === createTarget) {
      setCreateError(t("errorSelfRelation"));
      return;
    }
    setCreateBusy(true);
    setCreateError("");
    const result = await sendTopicJson<{ relation: TopicRelationDto }>(
      `/api/w/${workspaceId}/topic-relations`,
      "POST",
      {
        sourceTopicId: createSource,
        targetTopicId: createTarget,
        type: createType
      }
    );
    if (!result.ok) {
      setCreateError(errorText(t, result.failure));
      setCreateBusy(false);
      return;
    }
    toast.success(t("relationshipCreated"));
    setCreateBusy(false);
    setSelectedId(createSource);
    await loadRelations(createSource);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <section className="rounded border border-border bg-white p-3 shadow-card">
        <form onSubmit={applyControls} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[12rem] flex-1">
            <label htmlFor="graph-root" className="mb-1 block text-xs font-medium text-muted">
              {t("graphRootLabel")}
            </label>
            <select
              id="graph-root"
              value={controlRoot}
              onChange={(event) => setControlRoot(event.target.value)}
              className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
            >
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topicPathLabel(topics, topic.id)}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-muted">{t("graphTypesLabel")}</legend>
            <div className="flex flex-wrap gap-2">
              {TOPIC_RELATION_TYPES.map((type) => (
                <label key={type} className="flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={controlTypes.includes(type)}
                    onChange={() => toggleType(type)}
                  />
                  {type === "RELATED_TO"
                    ? t("relationTypeRelated")
                    : t("relationTypePrerequisite")}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="graph-depth" className="mb-1 block text-xs font-medium text-muted">
              {t("graphDepthLabel")}
            </label>
            <select
              id="graph-depth"
              value={controlDepth}
              onChange={(event) => setControlDepth(event.target.value)}
              className="rounded border border-control bg-white px-2 py-2 text-sm"
            >
              {Array.from({ length: MAX_TOPIC_GRAPH_DEPTH + 1 }, (_, value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="graph-limit" className="mb-1 block text-xs font-medium text-muted">
              {t("graphLimitLabel")}
            </label>
            <input
              id="graph-limit"
              type="number"
              min={MIN_TOPIC_GRAPH_NODE_LIMIT}
              max={MAX_TOPIC_GRAPH_NODE_LIMIT}
              value={controlLimit}
              onChange={(event) => setControlLimit(event.target.value)}
              className="w-24 rounded border border-control bg-white px-2 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="rounded bg-accent px-3 py-2 text-sm font-medium text-white"
          >
            {t("graphApply")}
          </button>
        </form>
        <p className="mt-2 text-xs text-muted">
          {t("graphLimitsHint", {
            depth: graph?.limits.depth ?? depth,
            nodeLimit: graph?.limits.nodeLimit ?? nodeLimit
          })}
        </p>
      </section>

      <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{t("graphTitle")}</h2>
              <p className="text-xs text-muted">
                {t("graphSummary", {
                  nodes: graph.nodes.length,
                  edges: graph.edges.length
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-4 rounded border border-border bg-white px-3 py-2 text-xs text-muted">
              <span className="font-medium text-ink">{t("graphLegend")}</span>
              <span className="flex items-center gap-1.5">
                <svg aria-hidden="true" width="34" height="8"><line x1="1" y1="4" x2="33" y2="4" stroke="currentColor" strokeWidth="1.75" strokeDasharray="7 5" /></svg>
                {t("legendSymmetric")}
              </span>
              <span className="flex items-center gap-1.5">
                <svg aria-hidden="true" width="34" height="10"><line x1="1" y1="5" x2="26" y2="5" stroke="currentColor" strokeWidth="1.75" /><path d="M26 1 L33 5 L26 9 z" fill="currentColor" /></svg>
                {t("legendDirected")}
              </span>
            </div>
            {graph.truncated ? (
              <div role="status" className="rounded border border-accent/30 bg-accent/5 px-3 py-2 text-xs text-ink">
                <p>{t("graphTruncated")}</p>
                <p className="mt-1 text-muted">
                  {graph.nodeLimitReached ? t("graphNodeLimitReached") : null}
                  {graph.nodeLimitReached && graph.depthLimitReached ? " · " : null}
                  {graph.depthLimitReached ? t("graphDepthLimitReached") : null}
                </p>
              </div>
            ) : null}
            <TopicGraphCanvas
              graph={graph}
              selectedId={selectedId}
              onSelect={setSelectedId}
              labels={{
                canvasAria: t("graphCanvasAria"),
                nodeAria: (name) => t("graphNodeAria", { name }),
                edgeAria: (type, source, target) =>
                  type === "PREREQUISITE_OF"
                    ? t("graphDirectedEdgeAria", { source, target })
                    : t("graphSymmetricEdgeAria", { source, target })
              }}
            />
            {graph.edges.length === 0 ? (
              <p className="rounded border border-border bg-white px-3 py-3 text-sm text-muted">
                {t("graphNoRelationsBody")}
              </p>
            ) : null}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded border border-border bg-white p-3 shadow-card">
              <h2 className="text-sm font-semibold">{t("graphSelected")}</h2>
              {!selectedNode ? (
                <p className="mt-2 text-sm text-muted">{t("selectPromptBody")}</p>
              ) : (
                <div className="mt-2 space-y-2">
                  <p data-testid="graph-selected-name" className="text-lg font-semibold">{selectedNode.name}</p>
                  <p className="text-xs text-muted">{selectedPath}</p>
                  <p className="text-sm text-muted">
                    {selectedNode.description || t("noDescription")}
                  </p>
                  <p className="text-xs text-muted">
                    {t("graphSelectedMeta", {
                      distance: selectedNode.distance,
                      neighbors: neighborCount
                    })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectedNode.id !== graph.rootTopicId ? (
                      <button
                        type="button"
                        className="rounded border border-accent/40 px-2.5 py-1 text-xs text-accent hover:bg-accent/5"
                        onClick={() =>
                          router.push(buildTopicGraphHref({ rootId: selectedNode.id, types, depth, nodeLimit }))
                        }
                      >
                        {t("graphCenterHere")}
                      </button>
                    ) : null}
                    <Link
                      href={buildTopicHierarchyHref({ topicId: selectedNode.id })}
                      className="rounded border border-border px-2.5 py-1 text-xs"
                    >
                      {t("graphOpenHierarchy")}
                    </Link>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded border border-border bg-white p-3 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">
                  {t("relationshipHeading", { name: selectedNode?.name ?? "" })}
                </h2>
                {relationsLoading ? <span className="text-xs text-muted">{t("loadingRelations")}</span> : null}
              </div>
              {relationError ? <p role="alert" className="mt-2 text-xs text-danger">{relationError}</p> : null}
              {relations.length === 0 && !relationsLoading ? (
                <p className="mt-2 text-sm text-muted">{t("relationshipNone")}</p>
              ) : (
                <ul className="mt-2 divide-y divide-border rounded border border-border">
                  {relations.map((relation) => (
                    <RelationRow
                      key={relation.id}
                      workspaceId={workspaceId}
                      relation={relation}
                      selectedTopicId={selectedNode?.id ?? graph.rootTopicId}
                      role={role}
                      currentUserId={currentUserId}
                      writable={writable}
                      onChanged={() => {
                        void loadRelations();
                        router.refresh();
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded border border-border bg-white p-3 shadow-card">
            <h2 className="text-sm font-semibold">{t("relationshipCreateHeading")}</h2>
            {!writable ? (
              <p className="mt-2 text-xs text-muted">{t("archivedWorkspace")}</p>
            ) : !canCreate ? (
              <p className="mt-2 text-xs text-muted">
                {topics.length < 2 ? t("relationshipNeedsTwoTopics") : t("adminHint")}
              </p>
            ) : (
              <form onSubmit={(event) => void createRelationship(event)} className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="relationship-type" className="mb-1 block text-xs font-medium text-muted">
                    {t("relationshipType")}
                  </label>
                  <select
                    id="relationship-type"
                    value={createType}
                    onChange={(event) => setCreateType(event.target.value as TopicRelationType)}
                    className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
                  >
                    <option value="RELATED_TO">{t("relationTypeRelated")}</option>
                    <option value="PREREQUISITE_OF">{t("relationTypePrerequisite")}</option>
                  </select>
                  <p className="mt-1 text-[11px] text-muted">
                    {createType === "RELATED_TO"
                      ? t("relationTypeRelatedDescription")
                      : t("relationTypePrerequisiteDescription")}
                  </p>
                </div>
                <div>
                  <label htmlFor="relationship-source" className="mb-1 block text-xs font-medium text-muted">
                    {createType === "PREREQUISITE_OF" ? t("relationshipPrerequisite") : t("relationshipSource")}
                  </label>
                  <select
                    id="relationship-source"
                    value={createSource}
                    onChange={(event) => setCreateSource(event.target.value)}
                    className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
                  >
                    {topics.map((topic) => (
                      <option key={topic.id} value={topic.id} disabled={topic.id === createTarget}>
                        {topicPathLabel(topics, topic.id)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="relationship-target" className="mb-1 block text-xs font-medium text-muted">
                    {createType === "PREREQUISITE_OF" ? t("relationshipDependent") : t("relationshipTarget")}
                  </label>
                  <select
                    id="relationship-target"
                    value={createTarget}
                    onChange={(event) => setCreateTarget(event.target.value)}
                    className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
                  >
                    {topics.map((topic) => (
                      <option key={topic.id} value={topic.id} disabled={topic.id === createSource}>
                        {topicPathLabel(topics, topic.id)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    data-testid="relationship-create-submit"
                    disabled={createBusy}
                    className="rounded bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    {createBusy ? t("relationshipCreating") : t("relationshipCreate")}
                  </button>
                </div>
                {createError ? (
                  <p role="alert" className="text-xs text-danger sm:col-span-2">{createError}</p>
                ) : null}
              </form>
            )}
          </section>
    </div>
  );
}
