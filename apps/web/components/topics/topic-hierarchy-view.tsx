"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type MouseEvent
} from "react";
import {
  canCreateTopic,
  canManageTopicStructure,
  type WorkspaceRole
} from "@paper-viewer/core/permissions";
import type {
  TopicDto,
  TopicHierarchyDto,
  TopicPaperDto,
  TopicRelationDto
} from "@paper-viewer/db/topic-graph";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import { sendTopicJson } from "@/lib/topic-client";
import {
  buildParentOptions,
  buildTopicGraphHref,
  buildTopicHierarchyHref,
  buildTopicTree,
  initialExpandedTopicIds,
  invalidMoveReason,
  relativeRelationDirection,
  toggleExpandedTopic,
  topicErrorKey,
  topicPath,
  topicPathLabel,
  type ParentOption
} from "@/lib/topic-ui";
import { TopicTree } from "./topic-tree";

type ArchiveAction = "archive" | "restore";

function errorText(
  t: (key: string) => string,
  failure: { code?: string; status: number }
): string {
  return t(topicErrorKey(failure.code, failure.status));
}

function ParentSelect({
  id,
  value,
  onChange,
  options,
  rootLabel,
  label,
  disabled = false
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: ParentOption[];
  rootLabel: string;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded border border-control bg-white px-3 py-2 text-sm disabled:opacity-60"
      >
        {options.map((option) => (
          <option key={option.id ?? "root"} value={option.id ?? ""} disabled={option.disabled}>
            {option.id === null ? rootLabel : option.label}
            {option.disabled ? " —" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

function CreateTopicPanel({
  workspaceId,
  topics,
  defaultParentId,
  onCancel,
  onCreated
}: {
  workspaceId: string;
  topics: TopicDto[];
  defaultParentId: string | null;
  onCancel: () => void;
  onCreated: (topicId: string) => void;
}) {
  const t = useTranslations("topics");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState(defaultParentId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => buildParentOptions(topics, ""), [topics]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError(t("errorInvalidName"));
      return;
    }
    setBusy(true);
    setError("");
    const result = await sendTopicJson<{ topic: TopicDto }>(
      `/api/w/${workspaceId}/topics`,
      "POST",
      {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        parentId: parentId === "" ? null : parentId
      }
    );
    if (!result.ok) {
      setError(errorText(t, result.failure));
      setBusy(false);
      return;
    }
    toast.success(t("successCreated"));
    onCreated(result.data.topic.id);
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded border border-border bg-surface/50 p-3">
      <h3 className="text-sm font-semibold">{t("createHeading")}</h3>
      <div>
        <label htmlFor="topic-create-name" className="mb-1 block text-xs font-medium text-muted">
          {t("nameLabel")}
        </label>
        <input
          id="topic-create-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={1_000}
          autoFocus
          className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
          placeholder={t("namePlaceholder")}
        />
      </div>
      <div>
        <label htmlFor="topic-create-description" className="mb-1 block text-xs font-medium text-muted">
          {t("descriptionLabel")}
        </label>
        <textarea
          id="topic-create-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={2_000}
          rows={3}
          className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
          placeholder={t("descriptionPlaceholder")}
        />
      </div>
      <ParentSelect
        id="topic-create-parent"
        label={t("parentLabel")}
        value={parentId}
        onChange={setParentId}
        options={options}
        rootLabel={t("rootParent")}
      />
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded border border-border px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {t("cancel")}
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? t("creating") : t("create")}
        </button>
      </div>
    </form>
  );
}

function EditTopicPanel({
  workspaceId,
  topic,
  onCancel,
  onSaved
}: {
  workspaceId: string;
  topic: TopicDto;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("topics");
  const [name, setName] = useState(topic.name);
  const [description, setDescription] = useState(topic.description ?? "");
  const [sortOrder, setSortOrder] = useState(String(topic.sortOrder));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError(t("errorInvalidName"));
      return;
    }
    const parsedSort = Number(sortOrder);
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setError(t("errorInvalidSortOrder"));
      return;
    }
    setBusy(true);
    setError("");
    const result = await sendTopicJson<{ topic: TopicDto }>(
      `/api/w/${workspaceId}/topics/${topic.id}`,
      "PATCH",
      {
        name: name.trim(),
        description: description.trim() ? description.trim() : null,
        sortOrder: parsedSort
      }
    );
    if (!result.ok) {
      setError(errorText(t, result.failure));
      setBusy(false);
      return;
    }
    toast.success(t("successUpdated"));
    onSaved();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3 rounded border border-border bg-surface/50 p-3">
      <h3 className="text-sm font-semibold">{t("editHeading")}</h3>
      <div>
        <label htmlFor="topic-edit-name" className="mb-1 block text-xs font-medium text-muted">
          {t("nameLabel")}
        </label>
        <input
          id="topic-edit-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={1_000}
          className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor="topic-edit-description" className="mb-1 block text-xs font-medium text-muted">
          {t("descriptionLabel")}
        </label>
        <textarea
          id="topic-edit-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={2_000}
          rows={3}
          className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label htmlFor="topic-edit-order" className="mb-1 block text-xs font-medium text-muted">
          {t("sortOrderLabel")}
        </label>
        <input
          id="topic-edit-order"
          type="number"
          min={0}
          max={1_000_000}
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
          className="w-full rounded border border-control bg-white px-3 py-2 text-sm"
        />
        <p className="mt-1 text-xs text-muted">{t("sortOrderHint")}</p>
      </div>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded border border-border px-3 py-1.5 text-sm disabled:opacity-50"
        >
          {t("cancel")}
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? t("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}

function MoveTopicPanel({
  workspaceId,
  topic,
  topics,
  onCancel,
  onMoved
}: {
  workspaceId: string;
  topic: TopicDto;
  topics: TopicDto[];
  onCancel: () => void;
  onMoved: () => void;
}) {
  const t = useTranslations("topics");
  const [parentId, setParentId] = useState(topic.parentId ?? "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => buildParentOptions(topics, topic.id), [topics, topic.id]);
  const destinationId = parentId === "" ? null : parentId;
  const unchanged = destinationId === topic.parentId;

  function requestMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = invalidMoveReason(topics, topic.id, destinationId);
    if (invalid) {
      setError(invalid === "self" ? t("errorSelfParent") : t("errorCycle"));
      return;
    }
    if (unchanged) {
      setError(t("errorSameParent"));
      return;
    }
    setError("");
    setConfirming(true);
  }

  async function confirmMove() {
    setBusy(true);
    setError("");
    const result = await sendTopicJson<{ topic: TopicDto }>(
      `/api/w/${workspaceId}/topics/${topic.id}/hierarchy`,
      "PATCH",
      { parentId: destinationId }
    );
    if (!result.ok) {
      setConfirming(false);
      setError(errorText(t, result.failure));
      setBusy(false);
      return;
    }
    toast.success(t("successMoved"));
    setBusy(false);
    onMoved();
  }

  const destinationLabel =
    destinationId === null ? t("rootParent") : topicPathLabel(topics, destinationId);

  return (
    <>
      <form onSubmit={requestMove} className="space-y-3 rounded border border-border bg-surface/50 p-3">
        <h3 className="text-sm font-semibold">{t("moveHeading")}</h3>
        <p className="text-xs text-muted">{t("moveHelp")}</p>
        <ParentSelect
          id="topic-move-parent"
          label={t("moveDestination")}
          value={parentId}
          onChange={setParentId}
          options={options}
          rootLabel={t("rootParent")}
        />
        <p className="text-xs text-muted">
          {t("moveDestinationValue", { destination: destinationLabel })}
        </p>
        {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded border border-border px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {t("cancel")}
          </button>
          <button
            type="submit"
            data-testid="topic-move-submit"
            disabled={busy || unchanged}
            className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {t("move")}
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        message={t("moveConfirmBody", {
          name: topic.name,
          destination: destinationLabel
        })}
        confirmLabel={t("moveConfirm")}
        destructive={false}
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirming(false);
        }}
        onConfirm={() => void confirmMove()}
      />
    </>
  );
}

export function TopicHierarchyView({
  workspaceId,
  role,
  writable,
  topics,
  selectedTopic,
  relations,
  papers,
  includeArchived,
  loadError,
  invalidSelection
}: {
  workspaceId: string;
  role: WorkspaceRole;
  writable: boolean;
  topics: TopicDto[];
  selectedTopic: TopicHierarchyDto | null;
  relations: TopicRelationDto[];
  papers: TopicPaperDto[];
  includeArchived: boolean;
  loadError?: string;
  invalidSelection?: boolean;
}) {
  const t = useTranslations("topics");
  const router = useRouter();
  const locale = useLocale();
  const tree = useMemo(() => buildTopicTree(topics), [topics]);
  const selectedId = selectedTopic?.topic.id;
  const [expanded, setExpanded] = useState<string[]>(() =>
    initialExpandedTopicIds(topics, selectedId)
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(selectedId ?? null);
  const [editOpen, setEditOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [archiveAction, setArchiveAction] = useState<ArchiveAction | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const canCreate = writable && canCreateTopic(role);
  const canManage = writable && canManageTopicStructure(role);
  const selectedArchived = selectedTopic?.topic.archivedAt !== null && selectedTopic !== null;
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }),
    [locale]
  );

  useEffect(() => {
    if (!selectedId) return;
    setExpanded((current) => [
      ...new Set([...current, ...initialExpandedTopicIds(topics, selectedId)])
    ]);
  }, [selectedId, topics]);

  function goToTopic(topicId: string) {
    router.push(buildTopicHierarchyHref({ topicId, includeArchived }));
  }

  function onSelect(event: MouseEvent<HTMLAnchorElement>, topicId: string) {
    event.preventDefault();
    goToTopic(topicId);
  }

  function onCreated(topicId: string) {
    setCreateOpen(false);
    router.push(buildTopicHierarchyHref({ topicId, includeArchived }));
    router.refresh();
  }

  async function performArchive() {
    if (!selectedTopic || !archiveAction) return;
    const archived = archiveAction === "archive";
    setArchiveBusy(true);
    setActionError("");
    const result = await sendTopicJson<{ topic: TopicDto; archivedCount: number }>(
      `/api/w/${workspaceId}/topics/${selectedTopic.topic.id}`,
      "PATCH",
      { archived }
    );
    if (!result.ok) {
      setArchiveAction(null);
      setArchiveBusy(false);
      setActionError(errorText(t, result.failure));
      return;
    }
    toast.success(archived ? t("successArchived") : t("successRestored"));
    setArchiveBusy(false);
    setArchiveAction(null);
    if (archived && !includeArchived) {
      router.push(buildTopicHierarchyHref({ includeArchived }));
    }
    router.refresh();
  }

  const currentPath = selectedTopic ? topicPath(topics, selectedTopic.topic.id) : [];
  const relationCount = relations.length;
  const archivedToggleHref = buildTopicHierarchyHref({
    topicId: selectedArchived ? null : (selectedId ?? null),
    includeArchived: !includeArchived
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
      <section className="rounded border border-border bg-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <h2 className="text-sm font-semibold">{t("hierarchyTitle")}</h2>
          {canCreate ? (
            <button
              type="button"
              className="rounded bg-accent px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
              onClick={() => {
                setCreateParentId(selectedArchived ? null : (selectedId ?? null));
                setCreateOpen(true);
              }}
            >
              {t("createTopic")}
            </button>
          ) : null}
        </div>

        {loadError ? (
          <p role="alert" className="px-3 py-4 text-sm text-danger">{loadError}</p>
        ) : tree.roots.length === 0 ? (
          <div className="px-3 py-6 text-sm text-muted">
            <p className="font-medium text-ink">{t("emptyTitle")}</p>
            <p className="mt-1">{t("emptyBody")}</p>
            {canCreate ? (
              <button
                type="button"
                className="mt-3 rounded bg-accent px-3 py-1.5 text-xs font-medium text-white"
                onClick={() => {
                  setCreateParentId(null);
                  setCreateOpen(true);
                }}
              >
                {t("createTopic")}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="px-2 py-2">
            <TopicTree
              nodes={tree.roots}
              expandedIds={expanded}
              selectedId={selectedId}
              hrefFor={(topicId) => buildTopicHierarchyHref({ topicId, includeArchived })}
              onSelect={onSelect}
              onToggle={(topicId) => setExpanded((current) => toggleExpandedTopic(current, topicId))}
              labels={{
                navAria: t("treeAria"),
                expand: (name) => t("expandBranch", { name }),
                collapse: (name) => t("collapseBranch", { name }),
                archived: t("archivedBadge")
              }}
            />
          </div>
        )}

        {createOpen ? (
          <div className="border-t border-border p-3">
            <CreateTopicPanel
              workspaceId={workspaceId}
              topics={topics}
              defaultParentId={createParentId}
              onCancel={() => setCreateOpen(false)}
              onCreated={onCreated}
            />
          </div>
        ) : null}

        {tree.archived.length > 0 ? (
          <div className="border-t border-border px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted">{t("archivedHeading")}</p>
              <Link
                href={archivedToggleHref}
                className="text-xs text-accent hover:underline"
              >
                {includeArchived
                  ? t("hideArchived")
                  : t("showArchived", { count: tree.archived.length })}
              </Link>
            </div>
            {includeArchived ? (
              <ul className="mt-2 space-y-1">
                {tree.archived.map((topic) => (
                  <li key={topic.id}>
                    <a
                      href={buildTopicHierarchyHref({ topicId: topic.id, includeArchived })}
                      data-topic-id={topic.id}
                      aria-current={topic.id === selectedId ? "page" : undefined}
                      onClick={(event) => onSelect(event, topic.id)}
                      className={`flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs ${
                        topic.id === selectedId
                          ? "bg-accent/10 font-medium text-accent"
                          : "text-muted hover:bg-surface"
                      }`}
                    >
                      <span className="truncate">{topicPathLabel(topics, topic.id)}</span>
                      <span className="shrink-0 rounded bg-surface px-1.5 py-0.5">
                        {t("archivedBadge")}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[11px] text-muted">{t("archivedHint")}</p>
            )}
          </div>
        ) : null}
      </section>

      <section className="min-w-0 rounded border border-border bg-white shadow-card">
        {invalidSelection ? (
          <p role="alert" className="border-b border-border px-4 py-3 text-sm text-danger">
            {t("invalidSelection")}
          </p>
        ) : null}

        {!selectedTopic ? (
          <div className="px-4 py-10 text-center text-sm text-muted">
            <p className="font-medium text-ink">{t("selectPromptTitle")}</p>
            <p className="mt-1">{t("selectPromptBody")}</p>
          </div>
        ) : (
          <>
            <div className="border-b border-border px-4 py-3">
              <nav aria-label={t("breadcrumbAria")} className="flex flex-wrap items-center gap-1 text-xs text-muted">
                {currentPath.map((topic, index) => (
                  <span key={topic.id} className="flex items-center gap-1">
                    {index > 0 ? <span aria-hidden="true">/</span> : null}
                    {topic.id === selectedTopic.topic.id ? (
                      <span className="text-ink">{topic.name}</span>
                    ) : (
                      <a
                        className="hover:text-accent hover:underline"
                        href={buildTopicHierarchyHref({ topicId: topic.id, includeArchived })}
                        onClick={(event) => onSelect(event, topic.id)}
                      >
                        {topic.name}
                      </a>
                    )}
                  </span>
                ))}
              </nav>
              <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
                    {selectedTopic.topic.name}
                    {selectedArchived ? (
                      <span className="rounded bg-surface px-2 py-0.5 text-xs font-normal text-muted">
                        {t("archivedBadge")}
                      </span>
                    ) : null}
                  </h1>
                  <p className="mt-1 text-sm text-muted">
                    {selectedTopic.topic.description || t("noDescription")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!selectedArchived && canManage ? (
                    <>
                      <button
                        type="button"
                        className="rounded border border-border px-2.5 py-1 text-xs"
                        onClick={() => setEditOpen((open) => !open)}
                      >
                        {t("edit")}
                      </button>
                      <button
                        type="button"
                        className="rounded border border-border px-2.5 py-1 text-xs"
                        onClick={() => setMoveOpen((open) => !open)}
                      >
                        {t("move")}
                      </button>
                      <button
                        type="button"
                        className="rounded border border-danger-border px-2.5 py-1 text-xs text-danger"
                        onClick={() => setArchiveAction("archive")}
                      >
                        {t("archive")}
                      </button>
                    </>
                  ) : null}
                  {selectedArchived && canManage ? (
                    <button
                      type="button"
                      className="rounded bg-accent px-2.5 py-1 text-xs font-medium text-white"
                      onClick={() => setArchiveAction("restore")}
                    >
                      {t("restore")}
                    </button>
                  ) : null}
                  {!selectedArchived ? (
                    <Link
                      href={buildTopicGraphHref({ rootId: selectedTopic.topic.id })}
                      className="rounded border border-accent/40 px-2.5 py-1 text-xs text-accent hover:bg-accent/5"
                    >
                      {t("openGraph")}
                    </Link>
                  ) : null}
                </div>
              </div>
              {!canManage && !selectedArchived ? (
                <p className="mt-2 text-xs text-muted">{t("adminHint")}</p>
              ) : null}
              {!writable ? (
                <p className="mt-2 rounded border border-border bg-surface px-2 py-1.5 text-xs text-muted">
                  {t("archivedWorkspace")}
                </p>
              ) : null}
              {actionError ? <p role="alert" className="mt-2 text-xs text-danger">{actionError}</p> : null}
            </div>

            <div className="space-y-5 px-4 py-4">
              {editOpen && canManage && !selectedArchived ? (
                <EditTopicPanel
                  key={`edit-${selectedTopic.topic.id}`}
                  workspaceId={workspaceId}
                  topic={selectedTopic.topic}
                  onCancel={() => setEditOpen(false)}
                  onSaved={() => {
                    setEditOpen(false);
                    router.refresh();
                  }}
                />
              ) : null}
              {moveOpen && canManage && !selectedArchived ? (
                <MoveTopicPanel
                  key={`move-${selectedTopic.topic.id}`}
                  workspaceId={workspaceId}
                  topic={selectedTopic.topic}
                  topics={topics}
                  onCancel={() => setMoveOpen(false)}
                  onMoved={() => {
                    setMoveOpen(false);
                    router.refresh();
                  }}
                />
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{t("parentHeading")}</h2>
                  {selectedTopic.parent ? (
                    <a
                      className="mt-1 inline-block text-sm text-accent hover:underline"
                      href={buildTopicHierarchyHref({
                        topicId: selectedTopic.parent.id,
                        includeArchived
                      })}
                      onClick={(event) => onSelect(event, selectedTopic.parent!.id)}
                    >
                      {selectedTopic.parent.name}
                    </a>
                  ) : (
                    <p className="mt-1 text-sm text-muted">{t("noParent")}</p>
                  )}
                  <h2 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">{t("childrenHeading")}</h2>
                  {selectedTopic.children.length > 0 ? (
                    <ul className="mt-1 space-y-1">
                      {selectedTopic.children.map((child) => (
                        <li key={child.id}>
                          <a
                            className="text-sm text-accent hover:underline"
                            href={buildTopicHierarchyHref({ topicId: child.id, includeArchived })}
                            onClick={(event) => onSelect(event, child.id)}
                          >
                            {child.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-muted">{t("noChildren")}</p>
                  )}
                </div>
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">{t("metadataHeading")}</h2>
                  <dl className="mt-1 space-y-1 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">{t("depthLabel")}</dt>
                      <dd className="tabular-nums">{selectedTopic.topic.depth}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">{t("sortOrderLabel")}</dt>
                      <dd className="tabular-nums">{selectedTopic.topic.sortOrder}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">{t("createdAtLabel")}</dt>
                      <dd className="text-right">{dateFormat.format(selectedTopic.topic.createdAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted">{t("updatedAtLabel")}</dt>
                      <dd className="text-right">{dateFormat.format(selectedTopic.topic.updatedAt)}</dd>
                    </div>
                    {selectedTopic.topic.archivedAt ? (
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted">{t("archivedAtLabel")}</dt>
                        <dd className="text-right">{dateFormat.format(selectedTopic.topic.archivedAt)}</dd>
                      </div>
                    ) : null}
                  </dl>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {t("relationsHeading", { count: relationCount })}
                  </h2>
                  {!selectedArchived ? (
                    <Link
                      href={buildTopicGraphHref({ rootId: selectedTopic.topic.id })}
                      className="text-xs text-accent hover:underline"
                    >
                      {t("openGraph")}
                    </Link>
                  ) : null}
                </div>
                {relations.length === 0 ? (
                  <p className="mt-1 text-sm text-muted">{t("noRelations")}</p>
                ) : (
                  <ul className="mt-2 divide-y divide-border rounded border border-border">
                    {relations.map((relation) => {
                      const direction = relativeRelationDirection(relation, selectedTopic.topic.id);
                      const other =
                        relation.sourceTopicId === selectedTopic.topic.id
                          ? relation.targetTopic
                          : relation.sourceTopic;
                      const label =
                        direction === "symmetric"
                          ? t("relationSymmetric")
                          : direction === "outgoing"
                            ? t("relationOutgoing")
                            : t("relationIncoming");
                      return (
                        <li key={relation.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <div className="min-w-0">
                            <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                              {relation.type === "RELATED_TO"
                                ? t("relationTypeRelated")
                                : t("relationTypePrerequisite")}
                            </span>
                            <span className="ml-2 text-xs text-muted">{label}</span>
                            <a
                              className="ml-1 text-sm text-accent hover:underline"
                              href={buildTopicHierarchyHref({ topicId: other.id, includeArchived })}
                              onClick={(event) => onSelect(event, other.id)}
                            >
                              {other.name}
                            </a>
                          </div>
                          <span aria-hidden="true" className="text-muted">
                            {direction === "symmetric" ? "↔" : direction === "outgoing" ? "→" : "←"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {t("papersHeading", { count: papers.length })}
                </h2>
                {papers.length === 0 ? (
                  <p className="mt-1 text-sm text-muted">{t("noPapers")}</p>
                ) : (
                  <ul className="mt-2 divide-y divide-border rounded border border-border">
                    {papers.map((paper) => (
                      <li key={paper.paperId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <Link className="min-w-0 truncate text-sm hover:text-accent hover:underline" href={`/papers/${paper.paperId}`}>
                          {paper.title}
                        </Link>
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                          {paper.state === "archived" ? t("paperArchived") : paper.source}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={archiveAction !== null}
        message={
          archiveAction === "archive"
            ? t("archiveConfirmBody", { name: selectedTopic?.topic.name ?? "" })
            : t("restoreConfirmBody")
        }
        confirmLabel={archiveAction === "archive" ? t("archiveConfirm") : t("restoreConfirm")}
        destructive={archiveAction === "archive"}
        busy={archiveBusy}
        onCancel={() => {
          if (!archiveBusy) setArchiveAction(null);
        }}
        onConfirm={() => void performArchive()}
      />
    </div>
  );
}
