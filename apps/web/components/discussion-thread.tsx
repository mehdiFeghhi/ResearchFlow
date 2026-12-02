"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  DISCUSSION_BODY_MAX,
  canCreateDiscussion,
  canModifyDiscussion,
  type DiscussionAnchorType
} from "@paper-viewer/core/discussions";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  buildDiscussionQuery,
  discussionDepth,
  indexDiscussions,
  mergeDiscussionPages,
  type DiscussionItem,
  type DiscussionPage
} from "@/lib/discussion-ui";
import { MarkdownBody } from "./markdown-body";

type LoadState = "loading" | "ready" | "error";

/**
 * P5-T03 — a reusable thread anchored to a report, finding or human task.
 *
 * The server has already authorized the anchor before this component is shown;
 * every request still carries the authoritative Workspace from the page, and a
 * failed/duplicate mutation never rewrites the loaded thread optimistically.
 */
export function DiscussionThread({
  workspaceId,
  anchorType,
  anchorId,
  currentUserId,
  role,
  parentVisibility,
  parentAuthorId,
  workspaceActive
}: {
  workspaceId: string;
  anchorType: DiscussionAnchorType;
  anchorId: string;
  currentUserId: string;
  role: WorkspaceRole;
  parentVisibility: "PERSONAL" | "WORKSPACE";
  parentAuthorId: string | null;
  workspaceActive: boolean;
}) {
  const t = useTranslations("discussion");
  const [items, setItems] = useState<DiscussionItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const requestId = useRef(0);

  const canParticipate =
    workspaceActive &&
    canCreateDiscussion(role, parentVisibility, parentAuthorId === currentUserId);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState("loading");
    setItems([]);
    setCursor(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/discussions${buildDiscussionQuery(anchorType, anchorId)}`
      );
      if (id !== requestId.current) return;
      if (!response.ok) throw new Error("load failed");
      const page = (await response.json()) as DiscussionPage;
      if (id !== requestId.current) return;
      setItems(page.items);
      setCursor(page.nextCursor);
      setState("ready");
    } catch {
      if (id !== requestId.current) return;
      setState("error");
    }
  }, [anchorId, anchorType, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/discussions${buildDiscussionQuery(anchorType, anchorId, cursor)}`
      );
      if (!response.ok) throw new Error("load more failed");
      const page = (await response.json()) as DiscussionPage;
      setItems((previous) => mergeDiscussionPages(previous, page.items));
      setCursor(page.nextCursor);
    } catch {
      setActionError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  async function submit(bodyValue: string, parentId: string | null) {
    if (busy || bodyValue.trim() === "") return;
    setBusy(true);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/discussions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            anchorType,
            anchorId,
            body: bodyValue,
            ...(parentId ? { parentId } : {})
          })
        }
      );
      if (!response.ok) throw new Error("post failed");
      if (parentId) {
        setReplyTo(null);
        setReplyBody("");
      } else {
        setBody("");
      }
      await load();
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(id: string) {
    if (busy || editBody.trim() === "") return;
    setBusy(true);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/discussions/${encodeURIComponent(id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: editBody })
        }
      );
      if (!response.ok) throw new Error("save failed");
      const data = (await response.json()) as { discussion?: DiscussionItem };
      if (!data.discussion) throw new Error("missing discussion");
      setItems((previous) =>
        previous.map((item) => (item.id === data.discussion!.id ? data.discussion! : item))
      );
      setEditId(null);
      setEditBody("");
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/discussions/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error("delete failed");
      setItems((previous) =>
        previous.map((item) =>
          item.id === id
            ? { ...item, body: "", deleted: true, deletedAt: new Date().toISOString() }
            : item
        )
      );
      if (editId === id) {
        setEditId(null);
        setEditBody("");
      }
      if (replyTo === id) {
        setReplyTo(null);
        setReplyBody("");
      }
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  }

  const byId = indexDiscussions(items);

  function authorLabel(item: DiscussionItem): string {
    return `${item.author.name}${item.author.formerMember ? ` (${t("formerMember")})` : ""}`;
  }

  function canModify(item: DiscussionItem): boolean {
    return (
      workspaceActive &&
      canModifyDiscussion(role, item.author.id === currentUserId, parentVisibility)
    );
  }

  return (
    <section
      data-testid="discussion-thread"
      aria-label={t("title")}
      className="mt-2 rounded border border-border bg-surface/40 p-2"
    >
      <h4 className="text-xs font-semibold text-ink">{t("title")}</h4>

      {actionError ? (
        <p role="alert" className="mt-1 text-[11px] text-danger">
          {t("actionError")}
        </p>
      ) : null}

      {state === "loading" ? (
        <p role="status" className="mt-1 text-[11px] text-muted">
          {t("loading")}
        </p>
      ) : state === "error" ? (
        <div role="alert" className="mt-1 space-y-1 text-[11px] text-danger">
          <p>{t("loadError")}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded border border-control bg-white px-2 py-0.5 text-[11px] text-ink"
          >
            {t("retry")}
          </button>
        </div>
      ) : items.length === 0 ? (
        <p className="mt-1 text-[11px] text-muted">{t("empty")}</p>
      ) : (
        <ul className="mt-1 space-y-1.5">
          {items.map((item) => {
            const depth = discussionDepth(item, byId);
            return (
              <li
                key={item.id}
                data-testid="discussion-message"
                data-discussion-id={item.id}
                data-deleted={item.deleted ? "true" : "false"}
                style={{ marginLeft: `${Math.min(depth, 6) * 12}px` }}
                className="rounded border border-border bg-white px-2 py-1.5"
              >
                <p className="text-[10px] text-muted">{t("authoredBy", { name: authorLabel(item) })}</p>
                {item.deleted ? (
                  <p className="mt-0.5 text-[11px] italic text-muted">{t("deleted")}</p>
                ) : (
                  <>
                    {item.quotedText ? (
                      <blockquote className="mt-0.5 border-l-2 border-control pl-2 text-[11px] text-muted">
                        {item.quotedText}
                      </blockquote>
                    ) : null}
                    <div className="mt-0.5 text-xs text-ink">
                      <MarkdownBody className="text-xs">{item.body}</MarkdownBody>
                    </div>
                  </>
                )}
                {editId === item.id ? (
                  <form
                    className="mt-1 space-y-1"
                    data-testid="discussion-edit-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveEdit(item.id);
                    }}
                  >
                    <textarea
                      aria-label={t("editPlaceholder")}
                      value={editBody}
                      maxLength={DISCUSSION_BODY_MAX}
                      onChange={(event) => setEditBody(event.target.value)}
                      className="w-full rounded border border-control px-2 py-1 text-xs"
                      rows={3}
                    />
                    <div className="flex gap-1">
                      <button
                        type="submit"
                        disabled={busy || editBody.trim() === ""}
                        className="rounded border border-control bg-white px-2 py-0.5 text-[11px] disabled:opacity-60"
                      >
                        {busy ? t("saving") : t("save")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditId(null);
                          setEditBody("");
                        }}
                        className="rounded border border-control bg-white px-2 py-0.5 text-[11px] text-muted"
                      >
                        {t("cancel")}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {canParticipate && !item.deleted ? (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(item.id);
                          setReplyBody("");
                        }}
                        className="rounded border border-control bg-white px-1.5 py-0.5 text-[10px]"
                      >
                        {t("reply")}
                      </button>
                    ) : null}
                    {canModify(item) && !item.deleted ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditId(item.id);
                            setEditBody(item.body);
                          }}
                          className="rounded border border-control bg-white px-1.5 py-0.5 text-[10px]"
                        >
                          {t("edit")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void remove(item.id)}
                          className="rounded border border-control bg-white px-1.5 py-0.5 text-[10px] text-muted disabled:opacity-60"
                        >
                          {busy ? t("deleting") : t("delete")}
                        </button>
                      </>
                    ) : null}
                  </div>
                )}

                {replyTo === item.id ? (
                  <form
                    className="mt-1 space-y-1"
                    data-testid="discussion-reply-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submit(replyBody, item.id);
                    }}
                  >
                    <textarea
                      aria-label={t("replyPlaceholder")}
                      value={replyBody}
                      maxLength={DISCUSSION_BODY_MAX}
                      onChange={(event) => setReplyBody(event.target.value)}
                      className="w-full rounded border border-control px-2 py-1 text-xs"
                      rows={2}
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="submit"
                        disabled={busy || replyBody.trim() === ""}
                        className="rounded border border-control bg-white px-2 py-0.5 text-[11px] disabled:opacity-60"
                      >
                        {busy ? t("posting") : t("reply")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(null);
                          setReplyBody("");
                        }}
                        className="rounded border border-control bg-white px-2 py-0.5 text-[11px] text-muted"
                      >
                        {t("cancel")}
                      </button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {state === "ready" && cursor ? (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => void loadMore()}
          className="mt-1 rounded border border-control bg-white px-2 py-0.5 text-[11px]"
        >
          {loadingMore ? t("loadingMore") : t("loadMore")}
        </button>
      ) : null}

      {canParticipate ? (
        <form
          data-testid="discussion-create"
          className="mt-2 space-y-1"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(body, null);
          }}
        >
          <textarea
            aria-label={t("placeholder")}
            value={body}
            maxLength={DISCUSSION_BODY_MAX}
            onChange={(event) => setBody(event.target.value)}
            placeholder={t("placeholder")}
            className="w-full rounded border border-control px-2 py-1 text-xs"
            rows={2}
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy || body.trim() === ""}
              className="rounded border border-control bg-white px-2 py-1 text-[11px] disabled:opacity-60"
            >
              {busy ? t("posting") : t("post")}
            </button>
            <span className="text-[10px] text-muted">
              {t("characterCountWithMax", { count: body.length, max: DISCUSSION_BODY_MAX })}
            </span>
          </div>
        </form>
      ) : null}
    </section>
  );
}
