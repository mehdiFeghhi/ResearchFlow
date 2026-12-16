"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { BackButton } from "./back-button";
import { PaperGalaxyPortal } from "./galaxy/galaxy-portal";
import { ViewModeToggle } from "./view-mode-toggle";
import type { ViewMode } from "@/lib/view-mode";
import { CommentPanel } from "./comment-panel";
import { PaperChat } from "./paper-chat";
import { AnalysisPanel, type AnalysisView } from "./analysis-panel";
import { ReadingStateChips } from "./reading-state-chips";
import { DownloadPdfButton } from "./download-pdf-button";
import { AnnotationSidebar } from "./annotation-sidebar";
import { PaperLabelPicker } from "./paper-label-picker";
import { ProjectPicker, type ProjectOption } from "./project-picker";
import { RemovePaperButton } from "./remove-paper-button";
import { PaperProcessingStatus } from "./paper-processing-status";
import { ScholarIcon } from "./scholar-icon";
import { TopicChip } from "./topic-chip";
import type { CreateAnnotationInput } from "./pdf-annotator";
import type { ReadingState } from "@paper-viewer/core/paper-status";
import {
  canFilePaperToProject,
  type WorkspaceRole
} from "@paper-viewer/core/permissions";
import type { AnnotationView, LabelView } from "@/lib/annotation-types";
import type { DeepLinkSelection } from "@/lib/contribution-ui";
import { livePdfPath } from "@/lib/paper-pdf";
import type { PdfOutlineEntry } from "@/lib/pdf-outline";

// react-pdf-highlighter touches the DOM at import time, so the annotator is
// client-only.
const PdfAnnotator = dynamic(() => import("./pdf-annotator").then((m) => m.PdfAnnotator), {
  ssr: false
});

type PaperData = {
  id: string;
  /** Authoritative workspace id from the server, used for the T05 share route. */
  workspaceId: string;
  /** Archived workspaces are read-only; the share control is hidden there. */
  workspaceActive: boolean;
  title: string;
  authors: string[];
  arxivId: string | null;
  pdfUrl: string | null;
  externalUrl: string | null;
  abstract: string | null;
  hasPdf: boolean;
  /**
   * Whether there is anything to write an intro from: an abstract, or a PDF
   * whose text can be read. A catalog entry that never got a PDF has neither.
   */
  canGenerateIntro: boolean;
  /** The inline PDF is an arXiv preprint while the version of record is the conference's. */
  pdfIsPreprint: boolean;
  /** The edition it was accepted at, if any; named on the header as on the library row. */
  conference: { venue: string; year: number } | null;
  analysis: AnalysisView | null;
  comments: {
    id: string;
    body: string;
    parentId: string | null;
    pageNumber: number | null;
    quotedText: string | null;
    createdAt: Date;
    author: { id: string; email: string; name: string | null };
  }[];
  readingState: string;
  /** P2/T2-2 — nullable filing; null means the library root. */
  projectId: string | null;
  project: ProjectOption | null;
  projectOptions: ProjectOption[];
  annotationLabels: LabelView[];
  /** Paper-scope labels currently assigned to this paper. */
  paperLabels: LabelView[];
  /** Every paper-scope label in the workspace, i.e. what the picker can offer. */
  paperLabelOptions: LabelView[];
  currentUserId: string;
  currentUserRole: WorkspaceRole;
  /** L1a-07 — resolved archive permission; lifecycle mutations re-check server-side. */
  canArchive: boolean;
  /** T3-6 — permission-aware reprocess action for the processing badge. */
  canReprocessProcessing: boolean;
  /** Neighbours in the library ordering; null at either end of the list. */
  prevPaperId: string | null;
  nextPaperId: string | null;
};

type SidebarTab = "annotations" | "analysis" | "chat" | "comments";

/** Errors are stored as message keys, not rendered strings, so the banner follows the locale. */
type WorkspaceErrorKey =
  | "errorAnnotationCreate"
  | "errorAnnotationUpdate"
  | "errorAnnotationDelete"
  | "errorReply";

// 简介 leads: opening a paper starts with what it's about; clicking a
// highlight in the PDF still switches to 标注 automatically.
/**
 * Tab order, and what the `1`-`4` keys select. AI chat sits last: it is the
 * one panel that answers questions rather than showing what the workspace has
 * accumulated, so it reads as the tail of the row rather than an equal.
 */
const SIDEBAR_TABS = ["analysis", "annotations", "comments", "chat"] as const;

export function PaperWorkspace({
  paper,
  viewMode,
  initialSelection,
  initialPage,
  initialTab
}: {
  paper: PaperData;
  viewMode: ViewMode;
  /** Validated T06 deep link; the selection is applied once data is loaded. */
  initialSelection?: DeepLinkSelection | null;
  /**
   * M6 — canonical citation page from a retrieval result. The existing reader
   * scrolls to it once the document has loaded; an invalid/absent value is
   * ignored. No highlight or geometry is fabricated.
   */
  initialPage?: number | null;
  /** M6 — open the reader on a specific sidebar tab (e.g. the saved evidence). */
  initialTab?: SidebarTab | null;
}) {
  const t = useTranslations("workspace");
  const tCommon = useTranslations("common");
  const tDeepLink = useTranslations("deepLink");
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromParam = searchParams.get("from");
  const [activeTab, setActiveTab] = useState<SidebarTab>(initialTab ?? "analysis");
  const [annotations, setAnnotations] = useState<AnnotationView[]>([]);
  const [annotationsLoaded, setAnnotationsLoaded] = useState(false);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState(false);
  const [actionError, setActionError] = useState<WorkspaceErrorKey | null>(null);
  const scrollToAnnotation = useRef<((annotation: AnnotationView) => void) | null>(null);
  // Embedded PDF bookmarks, reported by the annotator once the document loads;
  // null while loading (or when the paper renders without the annotator).
  const [outline, setOutline] = useState<PdfOutlineEntry[] | null>(null);
  const scrollToPage = useRef<((page: number) => void) | null>(null);

  // Local mutations apply optimistically, so a poll response that started before
  // a mutation would resurrect deleted rows or drop just-created ones. Bumping
  // `mutationSeq` on every mutation invalidates any snapshot already in flight.
  const mutationSeq = useRef(0);
  // Raw body of the last applied poll: an identical response is dropped before
  // setState, so an idle 30s poll no longer re-renders the highlight layer and
  // sidebar with fresh-but-equal array identities.
  const lastAppliedRaw = useRef<string | null>(null);

  /** Every mutation goes through this: invalidates in-flight polls AND the raw-equality skip. */
  const bumpMutation = useCallback(() => {
    mutationSeq.current += 1;
    lastAppliedRaw.current = null;
  }, []);

  const refreshAnnotations = useCallback(async () => {
    const seq = mutationSeq.current;
    const response = await fetch(`/api/papers/${paper.id}/annotations`);
    if (!response.ok) return;
    const raw = await response.text();
    if (seq !== mutationSeq.current) return;
    if (raw === lastAppliedRaw.current) return;
    lastAppliedRaw.current = raw;
    const data = JSON.parse(raw) as { annotations: AnnotationView[] };
    setAnnotations(data.annotations);
    setAnnotationsLoaded(true);
  }, [paper.id]);

  useEffect(() => {
    // viewMode is not read here — the annotations endpoint reads the same
    // cookie — but it belongs in the deps: flipping the lens must refetch now,
    // not on the next poll. The bump lets the differently-filtered response
    // through the raw-equality skip and voids any in-flight fetch of the old
    // lens.
    bumpMutation();
    void refreshAnnotations();
    // 30s polling keeps collaborators' annotations flowing in without sockets.
    const timer = setInterval(() => void refreshAnnotations(), 30_000);
    return () => clearInterval(timer);
  }, [refreshAnnotations, bumpMutation, viewMode]);

  const focusCommentId = initialSelection?.type === "comment" ? initialSelection.id : null;
  /**
   * The URL is authoritative. Next keeps this component mounted across
   * `searchParams` changes, so a one-shot boolean froze the selection at the
   * first deep link. Reconcile per URL key instead: a changed key invalidates
   * the previous selection/notice, and an unchanged key is a no-op (so the
   * 30s annotation poll cannot re-apply or re-scroll a resolved link).
   */
  const deepLinkSync = useRef<{ key: string; reconciled: boolean } | null>(null);

  // Deep links are resolved only against datasets the viewer is already
  // authorized to receive. Missing, deleted, hidden, wrong-paper/wrong-workspace
  // and inaccessible targets all produce the same neutral notice — no oracle.
  useEffect(() => {
    if (!annotationsLoaded) return;
    const key = initialSelection ? `${initialSelection.type}:${initialSelection.id}` : "none";
    const previous = deepLinkSync.current;
    if (previous?.key !== key) {
      deepLinkSync.current = { key, reconciled: false };
      setDeepLinkNotice(false);
      setSelectedAnnotationId(null);
      if (!initialSelection) {
        // Deep link removed: no stale selection or notice may survive it.
        deepLinkSync.current = { key, reconciled: true };
        return;
      }
    }
    if (deepLinkSync.current?.reconciled || !initialSelection) return;
    const selection = initialSelection;

    if (selection.type === "annotation") {
      const found = annotations.find((annotation) => annotation.id === selection.id);
      if (!found) {
        setDeepLinkNotice(true);
      } else {
        setSelectedAnnotationId(found.id);
        setActiveTab("annotations");
        scrollToAnnotation.current?.(found);
      }
      deepLinkSync.current = { key, reconciled: true };
      return;
    }
    if (paper.comments.some((comment) => comment.id === selection.id && comment.parentId === null)) {
      // Paper-level roots live in the comments tab; CommentPanel focuses the anchor.
      setActiveTab("comments");
      deepLinkSync.current = { key, reconciled: true };
      return;
    }
    const owner = annotations.find((annotation) =>
      annotation.comments.some((comment) => comment.id === selection.id)
    );
    if (owner) {
      // Annotation threads live in the annotations tab; the sidebar expands the
      // thread and focuses the anchored row.
      setSelectedAnnotationId(owner.id);
      setActiveTab("annotations");
    } else {
      setDeepLinkNotice(true);
    }
    deepLinkSync.current = { key, reconciled: true };
  }, [initialSelection, annotationsLoaded, annotations, paper.comments]);

  /** T05 share success: mirror the new WORKSPACE visibility locally, then re-read. */
  const handleShare = useCallback(
    async (annotationId: string) => {
      bumpMutation();
      setAnnotations((previous) =>
        previous.map((annotation) =>
          annotation.id === annotationId
            ? { ...annotation, visibility: "WORKSPACE" as const }
            : annotation
        )
      );
      await refreshAnnotations();
    },
    [bumpMutation, refreshAnnotations]
  );

  const handleCreateAnnotation = useCallback(
    async (input: CreateAnnotationInput) => {
      const response = await fetch(`/api/papers/${paper.id}/annotations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input)
      });
      if (!response.ok) {
        setActionError("errorAnnotationCreate");
        // Throw so the selection tip stays open and the typed comment survives.
        throw new Error("annotation create failed");
      }
      bumpMutation();
      const { annotation } = (await response.json()) as { annotation: AnnotationView };
      setActionError(null);
      setAnnotations((prev) => [...prev, annotation]);
      setSelectedAnnotationId(annotation.id);
      setActiveTab("annotations");
      void refreshAnnotations();
    },
    [paper.id, refreshAnnotations]
  );

  const handleReply = useCallback(
    async (annotationId: string, body: string) => {
      const response = await fetch(`/api/papers/${paper.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, annotationId })
      });
      if (!response.ok) {
        setActionError("errorReply");
        throw new Error("Failed to post reply");
      }
      bumpMutation();
      setActionError(null);
      await refreshAnnotations();
    },
    [paper.id, refreshAnnotations]
  );

  /**
   * Edits and deletes of thread comments are author-only server-side; the sidebar
   * only offers them on the caller's own comments, and `CommentRow` reports a
   * rejection inline, so failures do not need the workspace-wide banner.
   */
  const mutateComment = useCallback(
    async (commentId: string, init: RequestInit) => {
      const response = await fetch(`/api/papers/${paper.id}/comments/${commentId}`, init);
      if (!response.ok) throw new Error("comment mutation failed");
      bumpMutation();
      await refreshAnnotations();
    },
    [paper.id, refreshAnnotations]
  );

  const handleEditComment = useCallback(
    (commentId: string, body: string) =>
      mutateComment(commentId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body })
      }),
    [mutateComment]
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => mutateComment(commentId, { method: "DELETE" }),
    [mutateComment]
  );

  /**
   * Re-labelling an annotation. Author-only server-side; the sidebar only
   * offers the action on the caller's own annotations. A rejection throws so
   * the picker stays open with the selection intact, and shows in the banner.
   */
  const handleUpdateLabels = useCallback(
    async (annotationId: string, labelIds: string[]) => {
      const response = await fetch(`/api/papers/${paper.id}/annotations/${annotationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ labelIds })
      });
      if (!response.ok) {
        setActionError("errorAnnotationUpdate");
        throw new Error("annotation label update failed");
      }
      bumpMutation();
      setActionError(null);
      await refreshAnnotations();
    },
    [paper.id, refreshAnnotations]
  );

  const handleDeleteAnnotation = useCallback(
    async (annotation: AnnotationView) => {
      const response = await fetch(`/api/papers/${paper.id}/annotations/${annotation.id}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        setActionError("errorAnnotationDelete");
        return;
      }
      bumpMutation();
      setActionError(null);
      setAnnotations((prev) => prev.filter((it) => it.id !== annotation.id));
      setSelectedAnnotationId((current) => (current === annotation.id ? null : current));
      void refreshAnnotations();
    },
    [paper.id, refreshAnnotations]
  );

  const registerScrollTo = useCallback((fn: (annotation: AnnotationView) => void) => {
    scrollToAnnotation.current = fn;
  }, []);

  const registerScrollToPage = useCallback((fn: (page: number) => void) => {
    scrollToPage.current = fn;
  }, []);

  /**
   * M6/M7 — jump to a canonical citation page. `onOutline` fires after the PDF
   * document has loaded (it always resolves, even to an empty array), so it is
   * the signal that the reader is ready to scroll. It fires again when the
   * reader swaps in its final document, which is why this re-applies rather
   * than guarding on a one-shot ref. It never runs on the annotation poll.
   */
  useEffect(() => {
    if (initialPage == null || initialPage <= 0) return;
    if (!outline) return;
    // `outline` changes again when the reader swaps in its final document
    // (React dev StrictMode loads it twice), so re-apply the citation page to
    // the new viewer. The effect only re-runs when the page or the document
    // changes, never on the annotation poll, so a reader's own scroll is safe.
    const timer = setTimeout(() => scrollToPage.current?.(initialPage), 0);
    return () => clearTimeout(timer);
  }, [initialPage, outline]);

  // Triage accelerators: j/k step through the library order, 1–4 switch the
  // sidebar tabs. Anything typed into a field never reaches these.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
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
      if (event.key === "j" && paper.nextPaperId) {
        router.push(`/papers/${paper.nextPaperId}`);
      } else if (event.key === "k" && paper.prevPaperId) {
        router.push(`/papers/${paper.prevPaperId}`);
      } else if (event.key >= "1" && event.key <= "4") {
        setActiveTab(SIDEBAR_TABS[Number(event.key) - 1]!);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [paper.nextPaperId, paper.prevPaperId, router]);

  const pdfUrl = paper.hasPdf ? `/api/papers/${paper.id}/file` : livePdfPath(paper);

  return (
    <div className="space-y-3">
      {/* Standalone back affordance at the page's top-left, outside the
          title card — it navigates the app, not the paper. */}
      <div className="flex items-center justify-between gap-2">
        <BackButton fallbackHref="/library" />
        <ViewModeToggle current={viewMode} />
      </div>
      {/* Below lg the sidebar stacks under the PDF instead of squeezing the
          reading column below a usable width. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section>
        {/* Compact header: the PDF below is the page's protagonist, so the
            card spends as little vertical space as possible. The arXiv link is
            reference material, not a primary action — it reads as a text link. */}
        <div className="mb-3 rounded border border-border bg-white shadow-card px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
          {/* Prev/next stays keyboard-only (j/k): the header links duplicated
              it and competed with the title for attention. */}
          <h1 className="text-lg font-semibold leading-snug">{paper.title}</h1>
          <p className="mt-1 text-xs text-muted">{paper.authors.join(", ")}</p>
          <PaperProcessingStatus
            paperId={paper.id}
            workspaceId={paper.workspaceId}
            canReprocess={paper.canReprocessProcessing}
          />
          {/* The links get their own line. A long author list would otherwise
              wrap them one at a time, leaving a lone icon on a line of its own. */}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {/* First on the line, as it is on the library row: the venue is the
                fact a reader looks for, and the identifiers beside it are how
                they would go and find the paper elsewhere. */}
            {paper.conference ? (
              <span className="whitespace-nowrap font-medium text-muted">
                {paper.conference.venue} {paper.conference.year}
              </span>
            ) : null}
            {paper.arxivId ? (
              <span className="flex items-center gap-1.5">
                <a
                  href={`https://arxiv.org/abs/${paper.arxivId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="whitespace-nowrap text-accent hover:underline"
                >
                  arXiv:{paper.arxivId}
                </a>
                {paper.pdfIsPreprint ? (
                  <span
                    title={tCommon("preprintNote")}
                    className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] text-muted"
                  >
                    {tCommon("preprint")}
                  </span>
                ) : null}
              </span>
            ) : null}
            {paper.externalUrl ? (
              <a
                href={paper.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="whitespace-nowrap text-accent hover:underline"
              >
                {tCommon("sourceLink")}
              </a>
            ) : null}
            {/* Always, alongside whatever else is known: Scholar answers a
                different question — what else is out there, who cites it, is
                there another version. */}
            <a
              href={`https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={tCommon("searchScholar")}
              title={tCommon("searchScholar")}
              className="inline-flex items-center"
            >
              <ScholarIcon />
            </a>
          </div>
          {/* Topics belong with the paper's other metadata, not inside the
              intro: they describe the paper, and the reader wants them while
              looking at the title — the intro panel can be on another tab. On
              their own line, above the labels: the model writes these, the
              reader chooses those, and mixing the two rows read as one set. */}
          {paper.analysis && paper.analysis.keywords.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {paper.analysis.keywords.map((keyword) => (
                <TopicChip key={keyword} topic={keyword} size="sm" />
              ))}
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <ProjectPicker
              workspaceId={paper.workspaceId}
              paperId={paper.id}
              currentProjectId={paper.projectId}
              currentProject={paper.project}
              options={paper.projectOptions}
              enabled={paper.workspaceActive && canFilePaperToProject(paper.currentUserRole)}
            />
            <PaperLabelPicker
              paperId={paper.id}
              assigned={paper.paperLabels}
              available={paper.paperLabelOptions}
            />
            {!paper.hasPdf && paper.arxivId ? (
              <DownloadPdfButton paperId={paper.id} arxivId={paper.arxivId} />
            ) : null}
            {pdfUrl ? (
              <a
                className="rounded border border-border px-3 py-1.5 text-sm text-muted transition-colors hover:bg-surface hover:text-ink"
                download
                href={pdfUrl}
              >
                {t("downloadFile")}
              </a>
            ) : null}
            {/* Destructive and workspace-wide, so it sits apart from the
                per-paper controls, at the far end of the row. */}
            {paper.canArchive ? (
              <span className="ml-auto">
                <RemovePaperButton paperId={paper.id} paperTitle={paper.title} />
              </span>
            ) : null}
          </div>
          </div>
          <div className="flex shrink-0 justify-center sm:justify-end" data-testid="paper-galaxy-portal-slot">
            <PaperGalaxyPortal
              compact
              from={fromParam}
              paperId={paper.id}
              workspaceId={paper.workspaceId}
            />
          </div>
          </div>
        </div>

        {pdfUrl ? (
          <>
            {!paper.hasPdf ? (
              <p className="mb-2 rounded border border-border bg-surface px-3 py-2 text-xs text-muted">
                {t("pdfFallbackNotice")}
              </p>
            ) : null}
            <PdfAnnotator
            pdfUrl={pdfUrl}
            annotations={annotations}
            annotationLabels={paper.annotationLabels}
            selectedId={selectedAnnotationId}
            onSelect={(id) => {
              setSelectedAnnotationId(id);
              setActiveTab("annotations");
            }}
            onCreate={handleCreateAnnotation}
            registerScrollTo={registerScrollTo}
            onOutline={setOutline}
            registerScrollToPage={registerScrollToPage}
            persistenceKey={paper.id}
            initialPage={initialPage}
          />
          </>
        ) : (
          <div className="flex items-center justify-center rounded border border-border bg-white shadow-card p-12 text-sm text-muted">
            {paper.abstract ? (
              <div className="max-w-2xl">
                <h2 className="font-semibold text-ink">{t("abstractHeading")}</h2>
                <p className="mt-2 leading-relaxed">{paper.abstract}</p>
              </div>
            ) : (
              <p>{t("noPdf")}</p>
            )}
          </div>
        )}
      </section>
      {/* Sticky full-height column (two-column layouts only): the tab panel
          flexes to whatever the viewport leaves over, so composers at the
          bottom always stay visible no matter how tall the header card is.
          Stacked below lg, the panel takes a fixed 70vh instead. */}
      <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6 lg:h-[calc(100vh-3rem)] lg:self-start">
        <div className="shrink-0 rounded border border-border bg-white shadow-card p-3">
          <ReadingStateChips paperId={paper.id} state={paper.readingState as ReadingState} showLabel />
        </div>

        {actionError ? (
          <p
            role="alert"
            className="rounded border border-danger-border bg-danger-surface px-3 py-2 text-xs text-danger-deep"
          >
            {t(actionError)}
          </p>
        ) : null}

        {/* One identical neutral message for every unavailable deep-link target. */}
        {deepLinkNotice ? (
          <p
            role="alert"
            data-testid="deep-link-unavailable"
            className="rounded border border-border bg-surface px-3 py-2 text-xs text-muted"
          >
            {tDeepLink("unavailable")}
          </p>
        ) : null}

        {/* Tab switcher */}
        <div className="flex shrink-0 rounded border border-border bg-white shadow-card overflow-hidden">
          {SIDEBAR_TABS.map((tab) => {
            const labels = {
              annotations: t("tabAnnotations"),
              analysis: t("tabAnalysis"),
              chat: t("tabChat"),
              comments: t("tabComments")
            };
            return (
              <button
                key={tab}
                className={`flex-1 px-2 py-2 text-sm font-medium transition-colors duration-150 ${activeTab === tab ? "bg-accent text-white" : "text-muted hover:bg-surface"}`}
                onClick={() => setActiveTab(tab)}
              >
                {labels[tab]}
              </button>
            );
          })}
        </div>

        {/* All four tab panels share this slot, so they line up exactly;
            min-w-0 keeps the min-width chain intact so wide chat/code content
            scrolls inside its panel instead of widening the 360px column. */}
        {/* key={activeTab} remounts the slot so each tab entrance replays the
            fade; the panels inside were conditionally mounted anyway. */}
        <div key={activeTab} className="h-[70vh] min-h-0 min-w-0 animate-fade-in lg:h-auto lg:flex-1">
        {activeTab === "annotations" ? (
          <AnnotationSidebar
            annotations={annotations}
            labels={paper.annotationLabels}
            currentUserId={paper.currentUserId}
            currentUserRole={paper.currentUserRole}
            selectedId={selectedAnnotationId}
            onSelect={setSelectedAnnotationId}
            // Selecting alone would not move the viewer when the row is already
            // selected, so the jump is asked for directly; the annotator makes
            // sure a fresh selection is not then scrolled to twice.
            onJump={(annotation) => {
              setSelectedAnnotationId(annotation.id);
              scrollToAnnotation.current?.(annotation);
            }}
            onReply={handleReply}
            onEditComment={handleEditComment}
            onDeleteComment={handleDeleteComment}
            onUpdateLabels={handleUpdateLabels}
            onDelete={handleDeleteAnnotation}
            paperId={paper.id}
            workspaceId={paper.workspaceId}
            workspaceActive={paper.workspaceActive}
            onShare={handleShare}
            focusCommentId={focusCommentId}
          />
        ) : activeTab === "analysis" ? (
          <AnalysisPanel
            analysis={paper.analysis}
            paperId={paper.id}
            canGenerate={paper.canGenerateIntro}
            outline={outline}
            onJumpToPage={(page) => scrollToPage.current?.(page)}
          />
        ) : activeTab === "chat" ? (
          <PaperChat paperId={paper.id} />
        ) : (
          <CommentPanel
            paperId={paper.id}
            comments={paper.comments}
            currentUserId={paper.currentUserId}
            currentUserRole={paper.currentUserRole}
            focusCommentId={focusCommentId}
          />
        )}
        </div>
      </aside>
      </div>
    </div>
  );
}
