"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { EventBus, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import { PdfControls } from "./pdf-controls";
import { FIT_WIDTH, fitViewerToPage, fitViewerToWidth, PDF_WORKER_SRC, zoomViewer } from "@/lib/pdf-viewer";
import { extractPdfOutline, type OutlineCapableDocument, type PdfOutlineEntry } from "@/lib/pdf-outline";

/**
 * Read-only PDF.js viewer for papers that are not in the library yet.
 * Renders pages with pdf.js instead of the browser plugin (iOS/WebKit frames
 * a multi-page PDF as one static page), now with embedded outline navigation,
 * page-number jump, document search and keyboard zoom shortcuts to match the
 * library reader's study affordances without annotation writes.
 */
export function PdfReader({ url, title }: { url: string; title: string }) {
  const t = useTranslations("pdf");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const eventBusRef = useRef<EventBus | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [outline, setOutline] = useState<PdfOutlineEntry[]>([]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [query, setQuery] = useState("");
  const [searchCount, setSearchCount] = useState<{ current: number; total: number } | null>(null);

  const pageCount = useMemo(() => viewerRef.current?.pagesCount ?? 0, [status]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setStatus("loading");
    setOutline([]);
    setCurrentPage(1);
    setPageInput("1");
    setSearchCount(null);
    GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC;

    const teardown = new AbortController();
    const { signal } = teardown;

    const eventBus = new EventBus();
    eventBusRef.current = eventBus;
    const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
    const findController = new PDFFindController({ eventBus, linkService });
    const viewer = new PDFViewer({
      container,
      eventBus,
      linkService,
      findController,
      abortSignal: signal
    } as ConstructorParameters<typeof PDFViewer>[0]);
    linkService.setViewer(viewer);
    viewerRef.current = viewer;

    eventBus.on(
      "pagesinit",
      () => {
        fitViewerToWidth(viewer);
        setCurrentPage(viewer.currentPageNumber || 1);
        setStatus("ready");
      },
      { signal }
    );

    eventBus.on(
      "pagechanging",
      (event: { pageNumber: number }) => {
        if (typeof event.pageNumber === "number") {
          setCurrentPage(event.pageNumber);
          setPageInput(String(event.pageNumber));
        }
      },
      { signal }
    );

    eventBus.on(
      "updatefindmatchescount",
      (event: { matchesCount?: { current?: number; total?: number } }) => {
        const total = event.matchesCount?.total;
        const current = event.matchesCount?.current;
        if (typeof total === "number" && total > 0) {
          setSearchCount({ current: typeof current === "number" ? current : 1, total });
        } else {
          setSearchCount(null);
        }
      },
      { signal }
    );
    eventBus.on(
      "updatefindcontrolstate",
      (event: { state?: number; matchesCount?: { current?: number; total?: number } }) => {
        const total = event.matchesCount?.total;
        const current = event.matchesCount?.current;
        if (typeof total === "number" && total > 0) {
          setSearchCount({ current: typeof current === "number" ? current : 1, total });
        } else if (event.state === 1 || event.state === 2 || event.state === 3) {
          setSearchCount({ current: 0, total: 0 });
        }
      },
      { signal }
    );

    const resizeObserver = new ResizeObserver(() => {
      if (viewer.currentScaleValue === FIT_WIDTH) fitViewerToWidth(viewer);
    });
    resizeObserver.observe(container);

    const loadingTask = getDocument(url);
    loadingTask.promise.then(
      (pdfDocument) => {
        if (signal.aborted) return;
        linkService.setDocument(pdfDocument);
        viewer.setDocument(pdfDocument);
        void extractPdfOutline(pdfDocument as unknown as OutlineCapableDocument).then((entries) => {
          if (!signal.aborted) setOutline(entries);
        });
      },
      () => {
        if (!signal.aborted) setStatus("error");
      }
    );

    return () => {
      teardown.abort();
      resizeObserver.disconnect();
      viewerRef.current = null;
      eventBusRef.current = null;
      viewer.setDocument(null as unknown as Parameters<PDFViewer["setDocument"]>[0]);
      void loadingTask.destroy();
    };
  }, [url]);

  function jumpToPage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const viewer = viewerRef.current;
    if (!viewer) return;
    const parsed = Number.parseInt(pageInput, 10);
    if (!Number.isFinite(parsed)) return;
    const target = Math.min(Math.max(1, parsed), Math.max(1, viewer.pagesCount));
    viewer.currentPageNumber = target;
    setCurrentPage(target);
    setPageInput(String(target));
  }

  function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const eventBus = eventBusRef.current;
    if (!eventBus) return;
    const text = query.trim();
    if (!text) {
      eventBus.dispatch("find", { source: window, type: "find", query: "", caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: false, matchDiacritics: false });
      setSearchCount(null);
      return;
    }
    eventBus.dispatch("find", {
      source: window,
      type: "find",
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: false,
      matchDiacritics: false
    });
  }

  function stepSearch(previous: boolean) {
    const eventBus = eventBusRef.current;
    if (!eventBus || !query.trim()) return;
    eventBus.dispatch("find", {
      source: window,
      type: "again",
      query: query.trim(),
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false
    });
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomViewer(viewerRef.current, "in");
    } else if (event.key === "-") {
      event.preventDefault();
      zoomViewer(viewerRef.current, "out");
    } else if (event.key.toLowerCase() === "f") {
      event.preventDefault();
      fitViewerToWidth(viewerRef.current);
    } else if (event.key === "0") {
      event.preventDefault();
      fitViewerToPage(viewerRef.current);
    }
  }

  return (
    <div
      className="flex h-[calc(100vh-3rem)] flex-col overflow-hidden rounded border border-border bg-surface"
      aria-label={title}
      onKeyDown={handleKeyDown}
      role="document"
      tabIndex={-1}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-white px-2 py-1.5 text-xs">
        <form className="flex items-center gap-1" onSubmit={jumpToPage}>
          <label className="sr-only" htmlFor="pdf-preview-page">{t("pageLabel")}</label>
          <input
            aria-label={t("pageLabel")}
            className="h-7 w-14 rounded border border-control bg-canvas/60 px-2 text-center text-xs"
            id="pdf-preview-page"
            inputMode="numeric"
            onChange={(event) => setPageInput(event.target.value)}
            value={pageInput}
          />
          <span className="text-muted">{t("pageOf", { total: pageCount || "—" })}</span>
        </form>
        <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={runSearch}>
          <label className="sr-only" htmlFor="pdf-preview-search">{t("searchLabel")}</label>
          <input
            aria-label={t("searchLabel")}
            className="h-7 min-w-0 flex-1 rounded border border-control bg-canvas/60 px-2 text-xs"
            id="pdf-preview-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
            value={query}
          />
          <button className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink" type="submit">{t("searchLabel")}</button>
          <button aria-label={t("searchPrevious")} className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink" onClick={() => stepSearch(true)} type="button">↑</button>
          <button aria-label={t("searchNext")} className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink" onClick={() => stepSearch(false)} type="button">↓</button>
          {searchCount ? (
            <span className="whitespace-nowrap text-muted" data-testid="pdf-search-count" role="status">
              {searchCount.total > 0 ? `${searchCount.current}/${searchCount.total}` : t("searchNoResults")}
            </span>
          ) : null}
        </form>
        <button
          aria-expanded={outlineOpen}
          className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink disabled:opacity-50"
          disabled={outline.length === 0}
          onClick={() => setOutlineOpen((value) => !value)}
          title={t("outline")}
          type="button"
        >
          {t("outline")}
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <PdfControls
          onZoomIn={() => zoomViewer(viewerRef.current, "in")}
          onFitWidth={() => fitViewerToWidth(viewerRef.current)}
          onFitPage={() => fitViewerToPage(viewerRef.current)}
          onZoomOut={() => zoomViewer(viewerRef.current, "out")}
        />
        {outlineOpen && outline.length > 0 ? (
          <aside className="absolute bottom-2 start-14 top-2 z-30 w-64 max-w-[70%] overflow-auto rounded border border-border bg-white p-2 shadow-overlay" aria-label={t("outline")}>
            <p className="px-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{t("outline")}</p>
            <ul className="space-y-0.5">
              {outline.map((entry, index) => (
                <li key={`${entry.page}-${index}`}>
                  <button
                    className={`w-full rounded px-1.5 py-1 text-start text-xs text-muted hover:bg-surface hover:text-ink ${entry.level > 0 ? "ps-4" : ""}`}
                    onClick={() => {
                      const viewer = viewerRef.current;
                      if (viewer) viewer.currentPageNumber = entry.page;
                      setCurrentPage(entry.page);
                      setPageInput(String(entry.page));
                    }}
                    type="button"
                  >
                    <span className="me-1.5 font-mono text-[10px] text-muted">{entry.page}</span>
                    {entry.title}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
        <div ref={containerRef} className="absolute inset-0 overflow-auto">
          <div className="pdfViewer" />
        </div>
        {status === "ready" ? null : (
          <p className="pointer-events-none absolute inset-x-0 top-0 p-4 text-sm text-muted">
            {status === "error" ? t("error") : t("loading")}
          </p>
        )}
      </div>
      <p className="sr-only">{t("keyboardHint")} {currentPage}</p>
    </div>
  );
}
