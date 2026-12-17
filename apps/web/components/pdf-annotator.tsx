"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement
} from "react";
import { Highlight, PdfHighlighter, PdfLoader } from "react-pdf-highlighter";
import type { Content, IHighlight, LTWH, LTWHP, Position, ScaledPosition } from "react-pdf-highlighter";
import "react-pdf-highlighter/dist/style.css";
import { annotationColor, DEFAULT_HIGHLIGHT_COLOR } from "@paper-viewer/core/labels";
import { LabelChip } from "./label-chip";
import { PdfControls } from "./pdf-controls";
import type { AnnotationView, LabelView } from "@/lib/annotation-types";
import { extractPdfOutline, type OutlineCapableDocument, type PdfOutlineEntry } from "@/lib/pdf-outline";
import { canvasCropRect, fitViewerToPage, fitViewerToWidth, PDF_WORKER_SRC, zoomViewer } from "@/lib/pdf-viewer";

export type CreateAnnotationInput = {
  type: "highlight" | "area";
  pageNumber: number;
  position: unknown;
  quotedText?: string;
  /** PNG data URL of the selected region; area annotations only. */
  areaImage?: string;
  labelIds: string[];
  firstComment?: string;
};

/**
 * The API rejects screenshots above 500KB. A very large area selection can
 * exceed that, and losing the thumbnail is better than losing the annotation,
 * so oversized images are dropped rather than sent.
 */
const MAX_AREA_IMAGE_LENGTH = 500_000;

/** Below this on either side, an area drag reads as a tap and is discarded. */
const MIN_AREA_SIZE_PX = 12;

type ViewportHighlight = IHighlight & { position: Position };


const noop = () => {};

type ReaderTextItem = { str?: string };
type ReaderPage = {
  getViewport(args: { scale: number }): { width: number; height: number };
  render(args: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: ReaderTextItem[] }>;
};
type ReaderDocument = {
  numPages: number;
  getPage(pageNumber: number): Promise<ReaderPage>;
  getPageLabels?: () => Promise<string[] | null>;
};

function PdfDocumentBridge({
  pdfDocument,
  onDocument
}: {
  pdfDocument: unknown;
  onDocument: (document: ReaderDocument) => void;
}) {
  useEffect(() => {
    onDocument(pdfDocument as ReaderDocument);
  }, [pdfDocument, onDocument]);
  return null;
}

function PdfThumbnails({
  pdfDocument,
  currentPage,
  onSelect
}: {
  pdfDocument: ReaderDocument | null;
  currentPage: number;
  onSelect: (page: number) => void;
}) {
  const t = useTranslations("pdf");
  const [rendered, setRendered] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!pdfDocument) return;
    let cancelled = false;
    setRendered({});
    setFailed(false);
    void (async () => {
      for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
        if (cancelled) return;
        try {
          const page = await pdfDocument.getPage(pageNumber);
          const base = page.getViewport({ scale: 1 });
          const scale = 112 / Math.max(1, base.width);
          const viewport = page.getViewport({ scale });
          const canvas = window.document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(viewport.width));
          canvas.height = Math.max(1, Math.round(viewport.height));
          const context = canvas.getContext("2d");
          if (!context) continue;
          await page.render({ canvasContext: context, viewport }).promise;
          if (cancelled) return;
          setRendered((current) => ({ ...current, [pageNumber]: canvas.toDataURL("image/png") }));
        } catch {
          if (!cancelled) setFailed(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfDocument]);
  if (!pdfDocument) return null;
  return (
    <aside
      aria-label={t("thumbnails")}
      className="absolute bottom-2 start-14 top-2 z-30 w-32 max-w-[45%] overflow-auto rounded border border-border bg-white p-1.5 shadow-overlay"
      data-testid="pdf-thumbnails"
    >
      <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">{t("thumbnails")}</p>
      {failed ? <p className="px-1 text-[10px] text-muted">{t("error")}</p> : null}
      <ul className="space-y-1.5">
        {Array.from({ length: pdfDocument.numPages }, (_, index) => index + 1).map((pageNumber) => (
          <li key={pageNumber}>
            <button
              aria-current={pageNumber === currentPage ? "page" : undefined}
              className={`block w-full rounded border p-1 text-start text-[10px] transition-colors ${
                pageNumber === currentPage
                  ? "border-accent bg-accent/10 text-accent"
                  : "border-transparent text-muted hover:border-border hover:text-ink"
              }`}
              data-testid={`pdf-thumbnail-${pageNumber}`}
              onClick={() => onSelect(pageNumber)}
              type="button"
            >
              {rendered[pageNumber] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img alt={`${t("pageLabel")} ${pageNumber}`} className="mb-1 h-auto w-full rounded-sm border border-border/60" src={rendered[pageNumber]} />
              ) : (
                <span className="mb-1 flex h-28 items-center justify-center rounded-sm border border-border/50 bg-surface text-[10px]">{pageNumber}</span>
              )}
              <span className="block text-center tabular-nums">{pageNumber}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/**
 * `scrollRef` is handed to us by `pagesinit`, so a jump requested while the
 * document is still laying itself out has nothing to call — and a jump to a page
 * the virtualised viewer has not built yet can miss for a moment too. One delayed
 * retry covers both without leaving a timer behind on every click.
 */
const SCROLL_RETRY_DELAY_MS = 300;

/** Matches the library's own wait, so a drag-resize still settles once. */
const REFIT_DEBOUNCE_MS = 500;

/**
 * `PdfHighlighter` cannot survive being mounted twice, which is exactly what
 * React StrictMode — Next's dev default — does. `componentDidMount` runs `init()`
 * again, and `init()` builds a fresh pdf.js `EventBus` while keeping the viewer
 * the first run created (`this.viewer = this.viewer || new PDFViewer(...)`). The
 * viewer therefore goes on dispatching to bus #1 while `attachRef` has just moved
 * every listener to bus #2, so `pagesinit` and `textlayerrendered` are never
 * delivered again. `pagesinit` is the only caller of `scrollRef`, which left
 * `scrollToRef` below permanently null: every sidebar jump silently did nothing,
 * and no highlight layer rendered until some unrelated prop change forced one.
 *
 * This subclass keeps one viewer bound to one bus. The first mount initialises as
 * usual; StrictMode's remount only re-subscribes to the bus the viewer actually
 * dispatches on, instead of building a second one.
 */
class StablePdfHighlighter extends PdfHighlighter<IHighlight> {
  private initialised = false;
  private refitTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bounded retry while pdf.js finishes creating its viewer/pages. */
  private pageScrollTimer: ReturnType<typeof setInterval> | null = null;
  /** Set once the reader zooms by hand; cleared by fit-to-width. */
  private scaleIsManual = false;

  /**
   * Re-fits the page to the pane, unless the reader has chosen a scale.
   *
   * The library re-applies `pdfScaleValue` ("page-width") whenever its
   * container is resized, unconditionally — which quietly undid zooming in.
   * Enlarging the page past the pane's width brings up a horizontal scrollbar,
   * and where scrollbars take layout space (Windows, Linux, macOS set to always
   * show them) that shrinks the container, which trips the observer, which puts
   * the scale back half a second later. Zooming out never adds a scrollbar, so
   * it appeared to work; on macOS's overlay scrollbars nothing resized and both
   * directions did.
   *
   * Whether the reader chose the scale is tracked here rather than read back
   * off the viewer: pdf.js already holds a numeric `currentScaleValue` by the
   * time the document is ready, so "the value is a number" would also suppress
   * the very first fit and leave the document unrendered.
   */
  private refitToWidth = () => {
    if (this.scaleIsManual) return;
    const { viewer } = this;
    if (!viewer) return;
    viewer.currentScaleValue = this.props.pdfScaleValue;
  };

  /** Zoom the page a step, and stop following the pane's width. */
  zoomBy(direction: "in" | "out") {
    this.scaleIsManual = true;
    zoomViewer(this.viewer, direction);
  }

  /** Back to filling the pane, and to re-fitting whenever it changes size. */
  zoomToFitWidth() {
    this.scaleIsManual = false;
    fitViewerToWidth(this.viewer);
  }

  /** Fit the whole current page inside the pane. */
  zoomToFitPage() {
    this.scaleIsManual = true;
    fitViewerToPage(this.viewer);
  }

  componentDidMount() {
    if (!this.initialised) {
      this.initialised = true;
      // Both the window listener and the container observer have to be pointed
      // at the guarded version, and the base debounced and captured the
      // original in its constructor — so replacing the method alone would leave
      // the observer still calling the one that ignores a manual scale.
      this.handleScaleValue = this.refitToWidth;
      this.debouncedScaleValue = () => {
        if (this.refitTimer !== null) clearTimeout(this.refitTimer);
        this.refitTimer = setTimeout(() => {
          this.refitTimer = null;
          this.refitToWidth();
        }, REFIT_DEBOUNCE_MS);
      };
      this.resizeObserver?.disconnect();
      this.resizeObserver =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(this.debouncedScaleValue);
      super.componentDidMount();
      return;
    }

    // A remount. `componentWillUnmount` has just dropped every listener, so put
    // them back — on the viewer's own bus. When the first `init()` is still in
    // flight there is no viewer yet and nothing to re-attach; that `init()`
    // subscribes on its own once it resolves.
    const { viewer } = this;
    if (!viewer) return;
    this.attachRef(viewer.eventBus);
    // `pagesinit` fires once per document and may already be past, so hand the
    // scroll callback out again by hand.
    if (viewer.pagesCount > 0) this.onDocumentReady();
    this.onTextLayerRendered();
  }

  componentWillUnmount() {
    if (this.refitTimer !== null) clearTimeout(this.refitTimer);
    this.refitTimer = null;
    if (this.pageScrollTimer !== null) clearInterval(this.pageScrollTimer);
    this.pageScrollTimer = null;
    super.componentWillUnmount();
  }

  /** Page-level jump for the outline panel (highlight jumps go via scrollRef). */
  scrollToPage(pageNumber: number) {
    // M7 — the citation can arrive before `PdfHighlighter.init()` has created
    // its viewer (the outline resolves as soon as the document is available).
    // A one-shot call would silently do nothing, so retry briefly until the
    // viewer exists and has page views. Once pages exist the jump is immediate.
    const tryScroll = (): boolean => {
      const viewer = this.viewer;
      if (!viewer) return false;
      if (viewer.pagesCount > 0) {
        this.scaleIsManual = true;
        viewer.scrollPageIntoView({ pageNumber });
        return true;
      }
      const bus = viewer.eventBus;
      const onReady = () => {
        bus.off("pagesinit", onReady);
        viewer.scrollPageIntoView({ pageNumber });
      };
      bus.on("pagesinit", onReady);
      return true;
    };

    if (tryScroll()) return;
    if (this.pageScrollTimer !== null) clearInterval(this.pageScrollTimer);
    let attempts = 0;
    this.pageScrollTimer = setInterval(() => {
      attempts += 1;
      if (tryScroll() || attempts > 100) {
        if (this.pageScrollTimer !== null) clearInterval(this.pageScrollTimer);
        this.pageScrollTimer = null;
      }
    }, 50);
  }

  /**
   * Crops an area annotation's thumbnail out of the page's canvas.
   *
   * The library's version multiplies the region by `window.devicePixelRatio` to
   * index into the canvas. pdf.js does not render at that ratio unconditionally
   * — it caps canvas area, so a large page on a high-ratio screen is rasterised
   * smaller — and when the two disagree the read runs past the canvas and
   * `drawImage` returns transparent pixels. Nothing fails: the annotation
   * saves, with a thumbnail that is simply blank. Measuring the scale off the
   * canvas is correct whatever pdf.js decided, and the clamp keeps a region
   * that overhangs the page from silently becoming empty.
   */
  screenshot(position: LTWH, pageNumber: number): string {
    const canvas = this.viewer?.getPageView(pageNumber - 1)?.canvas;
    if (!canvas || !canvas.clientWidth) return "";

    const scale = canvas.width / canvas.clientWidth;
    const source = canvasCropRect(position, scale, canvas.width, canvas.height);
    if (!source) return "";

    const target = document.createElement("canvas");
    // Sized in CSS pixels, as the library's own crop is: the thumbnail is shown
    // a couple of centimetres wide, and the API refuses screenshots over 500KB.
    target.width = Math.max(1, Math.round(source.width / scale));
    target.height = Math.max(1, Math.round(source.height / scale));
    const context = target.getContext("2d");
    if (!context) return "";
    context.drawImage(
      canvas,
      source.left,
      source.top,
      source.width,
      source.height,
      0,
      0,
      target.width,
      target.height
    );
    return target.toDataURL("image/png");
  }

  /**
   * Turns a point in client coordinates into one in the scroll container's
   * content, which is the frame every measurement below is in.
   */
  contentPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const container = this.containerNode;
    if (!container) return null;
    const box = container.getBoundingClientRect();
    return {
      x: clientX - box.left + container.scrollLeft,
      y: clientY - box.top + container.scrollTop
    };
  }

  /**
   * The page a rectangle starts on, and where that page sits, so the rectangle
   * can be re-expressed relative to it. Resolved from the page boxes rather
   * than by hit-testing, because the element under the pointer during an area
   * drag is the overlay that captured it.
   */
  pageAt(x: number, y: number): { pageNumber: number; left: number; top: number } | null {
    const container = this.containerNode;
    if (!container) return null;
    for (const node of container.querySelectorAll<HTMLElement>(".page")) {
      const pageNumber = Number(node.dataset.pageNumber);
      if (!pageNumber) continue;
      if (y < node.offsetTop || y > node.offsetTop + node.offsetHeight) continue;
      if (x < node.offsetLeft || x > node.offsetLeft + node.offsetWidth) continue;
      return { pageNumber, left: node.offsetLeft, top: node.offsetTop };
    }
    return null;
  }

  /**
   * Completes an area selection whose rectangle was captured elsewhere.
   *
   * The library's own area selection is mouse-only — it listens for
   * `mousedown`/`mousemove`/`mouseup` and discards anything that is not a
   * `MouseEvent` — and a finger dragging across a page produces none of those,
   * it scrolls. Its gate is `event.altKey` too, and a touch screen has no ⌥.
   * So the gesture is captured by the annotator and finished here, through the
   * same scaling, the same screenshot, the same tip and the same ghost
   * highlight the ⌥ drag goes through.
   *
   * `boundingRect` is relative to its page, as `viewportPositionToScaled` and
   * `screenshot` both expect.
   */
  finishAreaSelection(
    boundingRect: LTWHP & { pageNumber: number },
    renderTip: (
      position: ScaledPosition,
      content: Content,
      hideTipAndSelection: () => void,
      transformSelection: () => void
    ) => ReactElement
  ) {
    const { pageNumber } = boundingRect;
    const viewportPosition: Position = { boundingRect, rects: [], pageNumber };
    const scaledPosition = this.viewportPositionToScaled(viewportPosition);
    const content: Content = { image: this.screenshot(boundingRect, pageNumber) };

    this.setTip(
      viewportPosition,
      renderTip(
        scaledPosition,
        content,
        () => this.hideTipAndSelection(),
        // Freezes the region as a ghost highlight while labels are picked, so
        // the reader can still see what they marked.
        () =>
          this.setState({ ghostHighlight: { position: scaledPosition, content } }, () =>
            this.repaintHighlights()
          )
      )
    );
  }

  /**
   * The library repaints its highlight layers through a method it declares
   * private; it exists at runtime, and the ghost highlight above never appears
   * without it.
   */
  private repaintHighlights() {
    (this as unknown as { renderHighlightLayers: () => void }).renderHighlightLayers();
  }
}

/**
 * `PdfLoader` can hand a second document to the same `PdfHighlighter` instance —
 * StrictMode makes it load twice — and the library's own document-change path
 * re-inits in place, hitting the same viewer-versus-bus split described above.
 * Keying the highlighter on the document turns that into a clean remount.
 */
/**
 * Extracts the embedded bookmark outline once per document and reports it up.
 * Lives inside PdfLoader's render prop, which is the only place the document
 * proxy exists; renders nothing.
 */
function OutlineExtractor({
  pdfDocument,
  onOutline
}: {
  pdfDocument: OutlineCapableDocument;
  onOutline: (outline: PdfOutlineEntry[]) => void;
}) {
  useEffect(() => {
    let cancelled = false;
    void extractPdfOutline(pdfDocument).then((outline) => {
      if (!cancelled) onOutline(outline);
    });
    return () => {
      cancelled = true;
    };
  }, [pdfDocument, onOutline]);
  return null;
}

const documentKeys = new WeakMap<object, string>();
let documentKeySeq = 0;
function documentKey(pdfDocument: object): string {
  const existing = documentKeys.get(pdfDocument);
  if (existing) return existing;
  documentKeySeq += 1;
  const key = `pdf-${documentKeySeq}`;
  documentKeys.set(pdfDocument, key);
  return key;
}

/**
 * Leaving a highlight keeps the preview alive this long, so crossing the seam
 * between two rects of the same highlight — or the gap on the way to the card —
 * does not flicker it away.
 */
const PREVIEW_LEAVE_DELAY_MS = 120;
/** Matches `AnnotationPreview`'s `max-w-[260px]`; used to keep the card on screen. */
const PREVIEW_WIDTH = 260;
/** Distance between the highlight and the card, filled with padding so the pointer never crosses dead space. */
const PREVIEW_GAP = 8;
/** Below this much room above the highlight, the card flips underneath it. */
const PREVIEW_FLIP_THRESHOLD = 160;

/** An annotation together with the colour every view of it paints with. */
type AnnotationEntry = { annotation: AnnotationView; color: string };

type PreviewPlacement = { left: number; top: number; below: boolean };

type HoverPreview = PreviewPlacement & { annotationId: string };

type Bounds = { left: number; top: number; right: number; bottom: number };

/**
 * A `.pv-highlight` wrapper is a static block whose children are all absolutely
 * positioned, so its own box is empty. The painted geometry is the union of the
 * absolutely positioned parts — the text rects, or the area's box div —
 * measured in viewport coordinates so the card can be placed with
 * `position: fixed`, immune to the PDF's inner scrolling.
 *
 * The `position` test is what keeps the static wrappers out: they stretch to the
 * full layer width, and the area wrapper's 1px border even gives it a height, so
 * including them would anchor the card to the whole page instead of the mark.
 */
/**
 * Whether a viewport point lands on one of the wrapper's painted parts,
 * returning that part's area so overlapping annotations can resolve to the
 * most specific (smallest) one. Point-in-part, not point-in-union: the union
 * box of a multi-line highlight covers the gap between its lines.
 */
function hitAreaAtPoint(wrapper: HTMLElement, x: number, y: number): number | null {
  let best: number | null = null;
  for (const element of wrapper.querySelectorAll<HTMLElement>("*")) {
    if (getComputedStyle(element).position !== "absolute") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
    const area = rect.width * rect.height;
    if (best === null || area < best) best = area;
  }
  return best;
}

function measureHighlightBounds(wrapper: HTMLElement): Bounds | null {
  let bounds: Bounds | null = null;
  for (const element of wrapper.querySelectorAll<HTMLElement>("*")) {
    if (getComputedStyle(element).position !== "absolute") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    bounds = bounds
      ? {
          left: Math.min(bounds.left, rect.left),
          top: Math.min(bounds.top, rect.top),
          right: Math.max(bounds.right, rect.right),
          bottom: Math.max(bounds.bottom, rect.bottom)
        }
      : { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  }
  return bounds;
}

function placePreview(bounds: Bounds): PreviewPlacement {
  const half = PREVIEW_WIDTH / 2;
  const center = (bounds.left + bounds.right) / 2;
  const below = bounds.top < PREVIEW_FLIP_THRESHOLD;
  return {
    left: Math.min(Math.max(center, half + PREVIEW_GAP), window.innerWidth - half - PREVIEW_GAP),
    top: below ? bounds.bottom : bounds.top,
    below
  };
}

/**
 * The library keeps stable, unhashed BEM class names alongside its hashed CSS
 * module classes (`Highlight`, `Highlight__parts`, `Highlight__part`). We colour
 * text highlights by overriding `Highlight__part` from a per-highlight wrapper
 * that carries the colour in a CSS custom property. `!important` is required to
 * beat the module rules, including `._scrolledTo_… ._part_…`.
 */
const HIGHLIGHT_STYLES = `
/*
 * The whole highlight layer is transparent to the pointer: starting a text
 * selection on an already-highlighted sentence must anchor in the text layer
 * beneath (with pointer events on, the anchor landed on the highlight div and
 * dragging selected the entire page). Hover previews and click-to-select are
 * re-implemented with geometric hit-testing on the container instead.
 */
.pv-highlight,
.pv-highlight * {
  pointer-events: none !important;
}
.pv-highlight .Highlight__part {
  background: var(--pv-highlight-color, ${DEFAULT_HIGHLIGHT_COLOR}) !important;
  /* Light wash + multiply keeps the text underneath crisp and the colour
     recognisable without shouting; hover/selected only nudges it up. */
  opacity: 0.22;
  mix-blend-mode: multiply;
  transition: opacity 0.15s ease;
}
.pv-highlight:hover .Highlight__part,
.pv-highlight[data-scrolled-to="true"] .Highlight__part {
  opacity: 0.4;
}
`;

/**
 * Rendered highlights never round-trip through the library's `content.image`
 * path — `HighlightLayer` hands every highlight straight to `highlightTransform`
 * and `AreaHighlight` positions itself from `position.boundingRect`. Only the
 * live selection flow (`onSelectionFinished`) receives a screenshot, and the
 * library produces that itself. So area annotations carry empty content here and
 * their type is resolved from the annotation record instead.
 */
function toHighlight(annotation: AnnotationView): IHighlight {
  return {
    id: annotation.id,
    position: annotation.position as ScaledPosition,
    content: annotation.type === "area" ? {} : { text: annotation.quotedText ?? "" },
    comment: { text: annotation.comments[0]?.body ?? "", emoji: "" }
  };
}


function AnnotationPreview({ annotation }: { annotation: AnnotationView }) {
  const firstComment = annotation.comments[0];
  return (
    <div className="max-w-[260px] rounded border border-border bg-white p-2 text-xs shadow-overlay">
      <p className="text-muted">{annotation.author.name ?? annotation.author.email}</p>
      {/* Neither the quoted text nor the area screenshot: both reproduce what
          is already under the cursor. The preview carries only what the
          document cannot show — the labels and the discussion. */}
      {annotation.labels.length > 0 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {annotation.labels.map((label) => (
            <LabelChip key={label.id} name={label.name} color={label.color} />
          ))}
        </div>
      ) : null}
      {firstComment ? <p className="mt-1.5 line-clamp-3 text-ink">{firstComment.body}</p> : null}
    </div>
  );
}

function SelectionTip({
  labels,
  onConfirm,
  onCancel,
  onMount,
  onOpenChange
}: {
  labels: LabelView[];
  onConfirm: (labelIds: string[], firstComment?: string) => Promise<void>;
  onCancel: () => void;
  onMount: () => void;
  /** Reports the tip's lifetime so the container can suspend hover previews. */
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("annotations");
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const mountRef = useRef(onMount);
  mountRef.current = onMount;
  const openChangeRef = useRef(onOpenChange);
  openChangeRef.current = onOpenChange;

  // Freeze the selection as a ghost highlight while the user picks labels.
  useEffect(() => {
    mountRef.current();
    openChangeRef.current(true);
    return () => openChangeRef.current(false);
  }, []);

  function toggleLabel(id: string) {
    setSelectedLabelIds((current) =>
      current.includes(id) ? current.filter((it) => it !== id) : [...current, id]
    );
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const trimmed = comment.trim();
      await onConfirm(selectedLabelIds, trimmed ? trimmed : undefined);
    } catch {
      // Save failed: the workspace banner reports it; keep the tip open so
      // the selection, chosen labels and typed comment are not lost.
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-64 rounded border border-border bg-white p-3 shadow-overlay">
      {labels.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {labels.map((label) => (
            <button
              key={label.id}
              type="button"
              aria-pressed={selectedLabelIds.includes(label.id)}
              onClick={() => toggleLabel(label.id)}
              className="rounded"
            >
              <LabelChip
                name={label.name}
                color={label.color}
                dimmed={!selectedLabelIds.includes(label.id)}
              />
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        className="mt-2 w-full rounded border border-control px-2 py-1 text-xs"
        rows={2}
        placeholder={t("tipCommentPlaceholder")} aria-label={t("tipCommentPlaceholder")}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          className="rounded border border-border px-2 py-1 text-xs hover:bg-surface"
          onClick={onCancel}
          disabled={saving}
        >
          {t("tipCancel")}
        </button>
        <button
          type="button"
          className="rounded bg-accent transition-transform duration-150 active:scale-[0.98] px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
          onClick={handleSave}
          disabled={saving}
        >
          {t("tipSave")}
        </button>
      </div>
    </div>
  );
}

export function PdfAnnotator({
  pdfUrl,
  annotations,
  annotationLabels,
  selectedId,
  onSelect,
  onCreate,
  registerScrollTo,
  onOutline,
  registerScrollToPage,
  persistenceKey,
  initialPage
}: {
  pdfUrl: string;
  annotations: AnnotationView[];
  annotationLabels: LabelView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: (input: CreateAnnotationInput) => Promise<void>;
  registerScrollTo?: (fn: (annotation: AnnotationView) => void) => void;
  /** Reports the document's embedded bookmark outline (possibly []) once loaded. */
  onOutline?: (outline: PdfOutlineEntry[]) => void;
  registerScrollToPage?: (fn: (page: number) => void) => void;
  /** Local storage key for restoring the last viewed page in this browser. */
  persistenceKey?: string | null | undefined;
  /** Civil citation page from the URL; takes precedence over local persistence. */
  initialPage?: number | null | undefined;
}) {
  const tPdf = useTranslations("pdf");
  const [readerDocument, setReaderDocument] = useState<ReaderDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(initialPage && initialPage > 0 ? initialPage : 1);
  const [pageInput, setPageInput] = useState(String(initialPage && initialPage > 0 ? initialPage : 1));
  const [pageLabels, setPageLabels] = useState<string[] | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<Array<{ page: number; snippet: string }>>([]);
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchTooMany, setSearchTooMany] = useState(false);
  const [thumbnailsOpen, setThumbnailsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());
  const searchRunRef = useRef(0);
  const pageTrackerRafRef = useRef(0);
  const restoredPositionRef = useRef(false);

  // Everything derived from the server's annotations is built in one pass: the
  // shapes the library renders, and the record plus resolved colour that every
  // mark and hover card reads back.
  const { highlights, entries } = useMemo(() => {
    const built = new Map<string, AnnotationEntry>();
    return {
      highlights: annotations.map((annotation) => {
        built.set(annotation.id, { annotation, color: annotationColor(annotation.labels) });
        return toHighlight(annotation);
      }),
      entries: built
    };
  }, [annotations]);

  // The scroll callbacks below outlive the render that created them, so they read
  // the highlights through a ref rather than a closure.
  const highlightsRef = useRef<IHighlight[]>(highlights);
  highlightsRef.current = highlights;

  const scrollToRef = useRef<((highlight: IHighlight) => void) | null>(null);

  // The library's own `Popup`/`setTip` path is unreliable: it suppresses the tip
  // whenever a text selection is open, and its `MouseMonitor` closes on a stale
  // `mouseIn` closure. The preview below is owned end to end instead.
  const [hoverPreview, setHoverPreview] = useState<HoverPreview | null>(null);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The hovered `.pv-highlight`, kept for repositioning; null while no card is up. */
  const hoverWrapperRef = useRef<HTMLElement | null>(null);

  // The highlight layer is pointer-transparent (see HIGHLIGHT_STYLES), so
  // hover and click resolve geometrically against the live DOM. Scanning the
  // container (rather than a ref registry) also covers the duplicate layer a
  // StrictMode remount leaves behind: whichever copy is painted where the
  // pointer is wins.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastHitIdRef = useRef<string | null>(null);
  const moveRafRef = useRef(0);

  const hitTest = useCallback((x: number, y: number) => {
    const container = containerRef.current;
    if (!container) return null;
    let best: { id: string; wrapper: HTMLElement; area: number } | null = null;
    for (const wrapper of container.querySelectorAll<HTMLElement>(".pv-highlight")) {
      const id = wrapper.dataset.annotationId;
      if (!id) continue;
      const area = hitAreaAtPoint(wrapper, x, y);
      if (area === null) continue;
      if (!best || area < best.area) best = { id, wrapper, area };
    }
    return best;
  }, []);

  const cancelPreviewClose = useCallback(() => {
    if (leaveTimerRef.current === null) return;
    clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = null;
  }, []);

  const closePreview = useCallback(() => {
    hoverWrapperRef.current = null;
    setHoverPreview(null);
  }, []);

  /** Whether the create-annotation tip is on screen; read inside a rAF callback. */
  const tipOpenRef = useRef(false);
  const setTipOpen = useCallback(
    (open: boolean) => {
      tipOpenRef.current = open;
      // A preview already on screen when the tip opens has to go too.
      if (open) {
        lastHitIdRef.current = null;
        cancelPreviewClose();
        closePreview();
      }
    },
    [cancelPreviewClose, closePreview]
  );

  const openPreview = useCallback(
    (annotationId: string, wrapper: HTMLElement) => {
      cancelPreviewClose();
      const bounds = measureHighlightBounds(wrapper);
      if (!bounds) return;
      hoverWrapperRef.current = wrapper;
      setHoverPreview({ annotationId, ...placePreview(bounds) });
    },
    [cancelPreviewClose]
  );

  /**
   * The card is viewport-positioned while the PDF scrolls inside its own
   * container, so it has to follow its highlight — and drop itself when pdf.js
   * tears the page's layer down, which happens without a mouse-leave.
   */
  const repositionPreview = useCallback(() => {
    const wrapper = hoverWrapperRef.current;
    if (!wrapper) return;
    const bounds = wrapper.isConnected ? measureHighlightBounds(wrapper) : null;
    if (!bounds) {
      closePreview();
      return;
    }
    setHoverPreview((current) => (current ? { ...current, ...placePreview(bounds) } : current));
  }, [closePreview]);

  const schedulePreviewClose = useCallback(() => {
    cancelPreviewClose();
    leaveTimerRef.current = setTimeout(() => {
      leaveTimerRef.current = null;
      closePreview();
    }, PREVIEW_LEAVE_DELAY_MS);
  }, [cancelPreviewClose, closePreview]);

  useEffect(() => cancelPreviewClose, [cancelPreviewClose]);
  useEffect(
    () => () => {
      if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
    },
    []
  );

  const handleContainerMouseMove = useCallback(
    (event: ReactMouseEvent) => {
      const { clientX, clientY, buttons } = event;
      const target = event.target as HTMLElement | null;
      if (moveRafRef.current) return;
      moveRafRef.current = requestAnimationFrame(() => {
        moveRafRef.current = 0;
        // Mid-drag (text selection in progress): no previews in the way.
        if (buttons !== 0) {
          lastHitIdRef.current = null;
          schedulePreviewClose();
          return;
        }
        // The create-annotation tip is open. The reader is picking labels and
        // typing a first comment, and the tip covers the passage they just
        // selected — a preview for whatever highlight happens to sit under the
        // pointer would land on top of the form they are using.
        if (tipOpenRef.current) {
          lastHitIdRef.current = null;
          return;
        }
        if (target?.closest?.('[data-testid="annotation-hover-preview"]')) {
          cancelPreviewClose();
          return;
        }
        const hit = hitTest(clientX, clientY);
        if (hit && entries.has(hit.id)) {
          cancelPreviewClose();
          if (lastHitIdRef.current !== hit.id) {
            lastHitIdRef.current = hit.id;
            openPreview(hit.id, hit.wrapper);
          }
        } else {
          lastHitIdRef.current = null;
          schedulePreviewClose();
        }
      });
    },
    [cancelPreviewClose, entries, hitTest, openPreview, schedulePreviewClose]
  );

  const handleContainerClick = useCallback(
    (event: ReactMouseEvent) => {
      // The click that closes an area drag lands wherever the drag ended,
      // which is not a request to select whatever mark is under it.
      if (areaJustFinishedRef.current) {
        areaJustFinishedRef.current = false;
        return;
      }
      // A click that ends a text selection, or one inside the selection tip /
      // preview card, is not an annotation click.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('[data-testid="annotation-hover-preview"]')) return;
      if (target?.closest?.(".PdfHighlighter__tip-container")) return;
      const hit = hitTest(event.clientX, event.clientY);
      if (hit) onSelect(hit.id);
    },
    [hitTest, onSelect]
  );

  // A deleted annotation must not leave its card hanging.
  const previewEntry = hoverPreview ? entries.get(hoverPreview.annotationId) : undefined;

  const scrollRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The last id actually scrolled to, so one selection never scrolls twice. */
  const lastScrolledIdRef = useRef<string | null>(null);
  /** Set when a save is what will select the next annotation; see the effect below. */
  const skipScrollForNextSelectionRef = useRef(false);

  const scrollToId = useCallback((annotationId: string) => {
    if (scrollRetryRef.current !== null) {
      clearTimeout(scrollRetryRef.current);
      scrollRetryRef.current = null;
    }

    const attempt = () => {
      const scrollTo = scrollToRef.current;
      const target = highlightsRef.current.find((it) => it.id === annotationId);
      if (!scrollTo || !target) return false;
      lastScrolledIdRef.current = annotationId;
      scrollTo(target);
      return true;
    };

    if (attempt()) return;
    scrollRetryRef.current = setTimeout(() => {
      scrollRetryRef.current = null;
      attempt();
    }, SCROLL_RETRY_DELAY_MS);
  }, []);

  useEffect(
    () => () => {
      if (scrollRetryRef.current !== null) clearTimeout(scrollRetryRef.current);
    },
    []
  );

  const scrollToAnnotation = useCallback(
    (annotation: AnnotationView) => scrollToId(annotation.id),
    [scrollToId]
  );

  useEffect(() => {
    registerScrollTo?.(scrollToAnnotation);
  }, [registerScrollTo, scrollToAnnotation]);

  // Page jumps come from the outline panel; the instance ref survives the
  // StrictMode remount because the highlighter is keyed on the document.
  const highlighterRef = useRef<StablePdfHighlighter | null>(null);
  useEffect(() => {
    registerScrollToPage?.((page) => highlighterRef.current?.scrollToPage(page));
  }, [registerScrollToPage]);

  const jumpToPage = useCallback((rawPage: number) => {
    const total = Math.max(1, pageCount || readerDocument?.numPages || 1);
    const target = Math.min(Math.max(1, Math.floor(rawPage)), total);
    highlighterRef.current?.scrollToPage(target);
    setCurrentPage(target);
    setPageInput(String(target));
  }, [pageCount, readerDocument]);

  useEffect(() => {
    if (!readerDocument) return;
    setPageCount(readerDocument.numPages);
    pageTextCacheRef.current = new Map();
    setSearchMatches([]);
    setSearchIndex(0);
    setSearchTooMany(false);
    void (readerDocument.getPageLabels?.() ?? Promise.resolve(null))
      .then((labels) => setPageLabels(Array.isArray(labels) && labels.length > 0 ? labels : null))
      .catch(() => setPageLabels(null));
  }, [readerDocument]);

  // Restore the last page viewed in this browser unless the URL names a page.
  useEffect(() => {
    if (!readerDocument || restoredPositionRef.current) return;
    restoredPositionRef.current = true;
    if (initialPage && initialPage > 0) return;
    if (!persistenceKey) return;
    let saved = 0;
    try {
      saved = Number(window.localStorage.getItem(`rf-pdf-page:${persistenceKey}`) ?? "0");
    } catch {
      return;
    }
    if (!Number.isFinite(saved) || saved <= 0) return;
    const target = Math.min(Math.max(1, Math.round(saved)), readerDocument.numPages);
    const timer = window.setTimeout(() => {
      highlighterRef.current?.scrollToPage(target);
      setCurrentPage(target);
      setPageInput(String(target));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [readerDocument, initialPage, persistenceKey]);

  useEffect(() => {
    restoredPositionRef.current = false;
    pageTextCacheRef.current = new Map();
    setReaderDocument(null);
    setPageCount(0);
    setPageLabels(null);
    setSearchMatches([]);
    setSearchQuery("");
    setSearchOpen(false);
    setThumbnailsOpen(false);
  }, [pdfUrl]);

  // Persist the current page whenever it changes.
  useEffect(() => {
    if (!persistenceKey || !currentPage || !pageCount) return;
    try {
      window.localStorage.setItem(`rf-pdf-page:${persistenceKey}`, String(currentPage));
    } catch {
      // storage unavailable or full
    }
  }, [persistenceKey, currentPage, pageCount]);

  const locateCurrentPage = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const pages = container.querySelectorAll<HTMLElement>(".page[data-page-number]");
    if (pages.length === 0) return;
    const box = container.getBoundingClientRect();
    let bestPage = currentPage;
    let bestDistance = Number.POSITIVE_INFINITY;
    pages.forEach((page) => {
      const rect = page.getBoundingClientRect();
      if (rect.bottom < box.top || rect.top > box.bottom) return;
      const distance = Math.abs(rect.top - box.top);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestPage = Number(page.dataset.pageNumber ?? currentPage);
      }
    });
    if (Number.isFinite(bestPage) && bestPage !== currentPage) {
      setCurrentPage(bestPage);
      setPageInput(String(bestPage));
    }
  }, [currentPage]);

  const handleScrollCapture = useCallback(() => {
    repositionPreview();
    if (pageTrackerRafRef.current) return;
    pageTrackerRafRef.current = window.requestAnimationFrame(() => {
      pageTrackerRafRef.current = 0;
      locateCurrentPage();
    });
  }, [locateCurrentPage, repositionPreview]);

  useEffect(
    () => () => {
      if (pageTrackerRafRef.current) window.cancelAnimationFrame(pageTrackerRafRef.current);
    },
    []
  );

  const pageTextFor = useCallback(async (pageNumber: number): Promise<string> => {
    const cached = pageTextCacheRef.current.get(pageNumber);
    if (cached !== undefined) return cached;
    if (!readerDocument) return "";
    const page = await readerDocument.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => (typeof item.str === "string" ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    pageTextCacheRef.current.set(pageNumber, text);
    return text;
  }, [readerDocument]);

  const runSearch = useCallback(async (rawQuery: string) => {
    const query = rawQuery.trim();
    const runId = ++searchRunRef.current;
    setSearchTooMany(false);
    if (!query || !readerDocument) {
      setSearchMatches([]);
      setSearchIndex(0);
      return;
    }
    setSearchBusy(true);
    try {
      const needle = query.toLocaleLowerCase();
      const found: Array<{ page: number; snippet: string }> = [];
      const maxMatches = 500;
      let tooMany = false;
      for (let pageNumber = 1; pageNumber <= readerDocument.numPages && found.length <= maxMatches; pageNumber += 1) {
        if (searchRunRef.current !== runId) return;
        const text = await pageTextFor(pageNumber);
        if (!text) continue;
        const lower = text.toLocaleLowerCase();
        let from = 0;
        while (from <= lower.length) {
          const index = lower.indexOf(needle, from);
          if (index < 0) break;
          if (found.length >= maxMatches) {
            tooMany = true;
            break;
          }
          const start = Math.max(0, index - 70);
          const end = Math.min(text.length, index + query.length + 110);
          found.push({ page: pageNumber, snippet: text.slice(start, end).trim() });
          from = index + Math.max(1, needle.length);
        }
      }
      if (searchRunRef.current !== runId) return;
      setSearchMatches(found);
      setSearchTooMany(tooMany);
      setSearchIndex(0);
      if (found[0]) jumpToPage(found[0].page);
    } catch {
      if (searchRunRef.current === runId) {
        setSearchMatches([]);
        setSearchIndex(0);
      }
    } finally {
      if (searchRunRef.current === runId) setSearchBusy(false);
    }
  }, [jumpToPage, pageTextFor, readerDocument]);

  const stepSearch = useCallback((delta: number) => {
    if (searchMatches.length === 0) return;
    const next = (searchIndex + delta + searchMatches.length) % searchMatches.length;
    setSearchIndex(next);
    const match = searchMatches[next];
    if (match) jumpToPage(match.page);
  }, [jumpToPage, searchIndex, searchMatches]);

  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  // Reader keyboard shortcuts; every typing surface is left untouched.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        if (typing) return;
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape" && searchOpen) {
        setSearchOpen(false);
        return;
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        highlighterRef.current?.zoomBy("in");
      } else if (event.key === "-") {
        event.preventDefault();
        highlighterRef.current?.zoomBy("out");
      } else if (event.key === "0") {
        event.preventDefault();
        highlighterRef.current?.zoomToFitPage();
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        highlighterRef.current?.zoomToFitWidth();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen]);

  // Selecting from anywhere but the sidebar — creating an annotation, clicking a
  // mark — has to bring the target into view too. The sidebar's own jump has
  // already run by the time this fires and recorded the id, so it is not
  // repeated. Scroll only when the selection itself changes: the 30s poll
  // rebuilds `highlights` with a fresh identity, and reacting to that would yank
  // the reader back to the selected annotation every poll tick.
  useEffect(() => {
    if (!selectedId) {
      lastScrolledIdRef.current = null;
      return;
    }
    if (lastScrolledIdRef.current === selectedId) return;
    if (!highlights.some((it) => it.id === selectedId)) return;
    // A mark that was just drawn is already under the reader's eyes — the page
    // was on screen a moment ago, because that is where they drew it. Scrolling
    // it to the top of the pane moves the document out from under them for no
    // reason, so the selection that follows a creation is adopted without one.
    if (skipScrollForNextSelectionRef.current) {
      skipScrollForNextSelectionRef.current = false;
      lastScrolledIdRef.current = selectedId;
      return;
    }
    scrollToId(selectedId);
  }, [selectedId, highlights, scrollToId]);

  const handleSelectionFinished = useCallback(
    (
      position: ScaledPosition,
      content: Content,
      hideTipAndSelection: () => void,
      transformSelection: () => void
    ) => (
      <SelectionTip
        labels={annotationLabels}
        onCancel={hideTipAndSelection}
        onMount={transformSelection}
        onOpenChange={setTipOpen}
        onConfirm={async (labelIds, firstComment) => {
          await onCreate({
            type: content.image ? "area" : "highlight",
            pageNumber: position.pageNumber,
            position,
            labelIds,
            ...(content.text ? { quotedText: content.text } : {}),
            ...(content.image && content.image.length <= MAX_AREA_IMAGE_LENGTH
              ? { areaImage: content.image }
              : {}),
            ...(firstComment ? { firstComment } : {})
          });
          // Only once the save succeeded: a failed one selects nothing, and the
          // flag would otherwise swallow the next real jump.
          skipScrollForNextSelectionRef.current = true;
          hideTipAndSelection();
        }}
      />
    ),
    [annotationLabels, onCreate, setTipOpen]
  );

  // Area selection driven by a pointer rather than by ⌥ and a mouse. One shot:
  // arming it takes over the pane (the drag would otherwise scroll), so it
  // disarms itself the moment the rectangle is drawn.
  const [areaMode, setAreaMode] = useState(false);
  /** The rectangle being dragged, in this container's own coordinates. */
  const [areaRect, setAreaRect] = useState<LTWHP | null>(null);
  const areaStartRef = useRef<{ x: number; y: number } | null>(null);
  /** Set for the click that ends an area drag, which is not a mark click. */
  const areaJustFinishedRef = useRef(false);

  const handleAreaPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const box = containerRef.current?.getBoundingClientRect();
    if (!box) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    areaStartRef.current = { x: event.clientX, y: event.clientY };
    setAreaRect({ left: event.clientX - box.left, top: event.clientY - box.top, width: 0, height: 0 });
  }, []);

  const handleAreaPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = areaStartRef.current;
    const box = containerRef.current?.getBoundingClientRect();
    if (!start || !box) return;
    setAreaRect({
      left: Math.min(start.x, event.clientX) - box.left,
      top: Math.min(start.y, event.clientY) - box.top,
      width: Math.abs(event.clientX - start.x),
      height: Math.abs(event.clientY - start.y)
    });
  }, []);

  const handleAreaPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const start = areaStartRef.current;
      areaStartRef.current = null;
      areaJustFinishedRef.current = true;
      setAreaRect(null);
      setAreaMode(false);

      const highlighter = highlighterRef.current;
      if (!start || !highlighter) return;
      // A tap, or a drag too thin to be a region: arming the mode and changing
      // your mind should not leave a sliver of an annotation behind.
      if (
        Math.abs(event.clientX - start.x) < MIN_AREA_SIZE_PX ||
        Math.abs(event.clientY - start.y) < MIN_AREA_SIZE_PX
      ) {
        return;
      }

      const from = highlighter.contentPoint(
        Math.min(start.x, event.clientX),
        Math.min(start.y, event.clientY)
      );
      const to = highlighter.contentPoint(
        Math.max(start.x, event.clientX),
        Math.max(start.y, event.clientY)
      );
      if (!from || !to) return;
      // Anchored to the page the drag started on, as the ⌥ path is.
      const page = highlighter.pageAt(from.x, from.y);
      if (!page) return;

      highlighter.finishAreaSelection(
        {
          left: from.x - page.left,
          top: from.y - page.top,
          width: to.x - from.x,
          height: to.y - from.y,
          pageNumber: page.pageNumber
        },
        handleSelectionFinished
      );
    },
    [handleSelectionFinished]
  );

  const renderHighlight = useCallback(
    (highlight: ViewportHighlight, index: number) => {
      const entry = entries.get(highlight.id);
      const color = entry?.color ?? DEFAULT_HIGHLIGHT_COLOR;
      const isScrolledTo = selectedId === highlight.id;

      // Persisted highlights resolve their kind from the annotation record; the
      // library's transient ghost highlight has no record, and for those an
      // `image` is the only area marker available.
      const isArea = entry ? entry.annotation.type === "area" : Boolean(highlight.content?.image);

      // Clicks are handled by the container's geometric hit test — these
      // elements are pointer-transparent and never see them.
      //
      // Area boxes are a plain absolutely-positioned div, not the library's
      // `AreaHighlight`: that component wraps react-rnd, whose drag/resize we
      // disable entirely — and whose rendering goes stale after a rescale
      // (fit-to-width in a resized window updates its size but keeps the old
      // translate, leaving the box drifted off the region it marks). A div is
      // a pure function of the freshly converted viewport position.
      const inner = isArea ? (
        <div
          style={{
            position: "absolute",
            left: highlight.position.boundingRect.left,
            top: highlight.position.boundingRect.top,
            width: highlight.position.boundingRect.width,
            height: highlight.position.boundingRect.height,
            background: color,
            border: `1.5px solid ${color}`,
            opacity: isScrolledTo ? 0.3 : 0.16,
            mixBlendMode: "multiply"
          }}
        />
      ) : (
        <Highlight
          position={highlight.position}
          comment={highlight.comment}
          isScrolledTo={isScrolledTo}
        />
      );

      // The wrapper carries its annotation id for the geometric hit test —
      // with the layer pointer-transparent it never receives mouse events.
      return (
        <div
          key={`${highlight.id}-${index}`}
          data-annotation-id={highlight.id}
          className="pv-highlight"
          data-annotation-type={isArea ? "area" : "highlight"}
          data-scrolled-to={isScrolledTo ? "true" : "false"}
          style={{ "--pv-highlight-color": color } as CSSProperties}
        >
          {inner}
        </div>
      );
    },
    [entries, selectedId]
  );

  return (
    <div
      ref={containerRef}
      className="relative h-[calc(100vh-3rem)] overflow-hidden rounded border border-border bg-surface"
      // Scroll does not bubble, but the PDF's inner container's does reach here
      // in the capture phase.
      onScrollCapture={handleScrollCapture}
      onMouseMove={handleContainerMouseMove}
      onClick={handleContainerClick}
      // The pointer leaving the container entirely produces no further
      // mousemoves, so the close must hook the leave itself. Entering the
      // preview card does not count as leaving — it is a DOM child.
      onMouseLeave={() => {
        lastHitIdRef.current = null;
        schedulePreviewClose();
      }}
    >
      <style>{HIGHLIGHT_STYLES}</style>
      <PdfControls
        onZoomIn={() => highlighterRef.current?.zoomBy("in")}
        onFitWidth={() => highlighterRef.current?.zoomToFitWidth()}
        onFitPage={() => highlighterRef.current?.zoomToFitPage()}
        onZoomOut={() => highlighterRef.current?.zoomBy("out")}
        areaMode={areaMode}
        onToggleAreaMode={() => setAreaMode((armed) => !armed)}
      />
      <div className="absolute end-2 top-2 z-30 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-1 rounded border border-border bg-raised/95 p-1 text-xs shadow-overlay">
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = Number.parseInt(pageInput, 10);
            if (Number.isFinite(parsed)) jumpToPage(parsed);
          }}
        >
          <label className="sr-only" htmlFor="pdf-annotator-page">{tPdf("pageJump")}</label>
          <input
            aria-label={tPdf("pageJump")}
            className="h-7 w-12 rounded border border-control bg-canvas/60 px-1.5 text-center text-xs"
            data-testid="pdf-annotator-page"
            id="pdf-annotator-page"
            inputMode="numeric"
            onChange={(event) => setPageInput(event.target.value)}
            value={pageInput}
          />
          <span className="whitespace-nowrap text-muted">
            {pageLabels?.[currentPage - 1]
              ? `${pageLabels[currentPage - 1]} · ${tPdf("pageOf", { total: pageCount || "—" })}`
              : tPdf("pageOf", { total: pageCount || "—" })}
          </span>
        </form>
        <button
          aria-expanded={searchOpen}
          aria-label={tPdf("searchInDocument")}
          className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink"
          data-testid="pdf-search-toggle"
          onClick={() => setSearchOpen((open) => !open)}
          title={tPdf("searchInDocument")}
          type="button"
        >
          {tPdf("searchLabel")}
        </button>
        <button
          aria-expanded={thumbnailsOpen}
          aria-label={thumbnailsOpen ? tPdf("hideThumbnails") : tPdf("showThumbnails")}
          className="h-7 rounded border border-border px-2 text-muted hover:bg-surface hover:text-ink"
          data-testid="pdf-thumbnails-toggle"
          onClick={() => setThumbnailsOpen((open) => !open)}
          title={thumbnailsOpen ? tPdf("hideThumbnails") : tPdf("showThumbnails")}
          type="button"
        >
          {tPdf("thumbnails")}
        </button>
      </div>
      {searchOpen ? (
        <div
          className="absolute end-2 top-12 z-30 w-80 max-w-[calc(100%-1rem)] rounded border border-border bg-white p-2 shadow-overlay"
          data-testid="pdf-annotator-search"
        >
          <form
            className="flex items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch(searchQuery);
            }}
          >
            <label className="sr-only" htmlFor="pdf-annotator-search-input">{tPdf("searchInDocument")}</label>
            <input
              aria-label={tPdf("searchInDocument")}
              className="h-8 min-w-0 flex-1 rounded border border-control bg-canvas/60 px-2 text-xs"
              data-testid="pdf-annotator-search-input"
              id="pdf-annotator-search-input"
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={tPdf("searchPlaceholder")}
              ref={searchInputRef}
              value={searchQuery}
            />
            <button className="h-8 rounded border border-border px-2 text-xs text-muted hover:bg-surface hover:text-ink" data-testid="pdf-annotator-search-run" disabled={searchBusy} type="submit">
              {tPdf("searchLabel")}
            </button>
            <button aria-label={tPdf("searchPrevious")} className="h-8 rounded border border-border px-2 text-muted hover:bg-surface" disabled={searchMatches.length === 0} onClick={() => stepSearch(-1)} type="button">↑</button>
            <button aria-label={tPdf("searchNext")} className="h-8 rounded border border-border px-2 text-muted hover:bg-surface" disabled={searchMatches.length === 0} onClick={() => stepSearch(1)} type="button">↓</button>
            <button aria-label={tPdf("searchClose")} className="h-8 rounded border border-border px-2 text-muted hover:bg-surface" onClick={() => setSearchOpen(false)} type="button">×</button>
          </form>
          <p className="mt-1.5 text-[11px] text-muted" data-testid="pdf-annotator-search-count" role="status">
            {searchBusy
              ? tPdf("loading")
              : searchMatches.length > 0
                ? `${tPdf("searchMatches", { current: searchIndex + 1, total: searchMatches.length })}${searchTooMany ? ` · ${tPdf("searchTooMany")}` : ""}`
                : searchQuery.trim().length > 0
                  ? tPdf("searchNoResults")
                  : ""}
          </p>
          {searchMatches.length > 0 ? (
            <ul className="mt-1 max-h-56 space-y-1 overflow-auto">
              {searchMatches.map((match, index) => (
                <li key={`${match.page}-${index}`}>
                  <button
                    aria-current={index === searchIndex ? "true" : undefined}
                    className={`w-full rounded px-1.5 py-1 text-start text-[11px] ${
                      index === searchIndex ? "bg-accent/15 text-accent" : "text-muted hover:bg-surface hover:text-ink"
                    }`}
                    onClick={() => {
                      setSearchIndex(index);
                      jumpToPage(match.page);
                    }}
                    type="button"
                  >
                    <span className="me-1 font-mono text-[10px]">p.{match.page}</span>
                    {match.snippet}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {thumbnailsOpen ? (
        <PdfThumbnails currentPage={currentPage} onSelect={jumpToPage} pdfDocument={readerDocument} />
      ) : null}
      {/* Armed area selection: this layer takes the drag that would otherwise
          scroll the document, and paints the rectangle as it is drawn. */}
      {areaMode ? (
        <div
          data-testid="pdf-area-capture"
          className="absolute inset-0 z-20 cursor-crosshair"
          style={{ touchAction: "none" }}
          onPointerDown={handleAreaPointerDown}
          onPointerMove={handleAreaPointerMove}
          onPointerUp={handleAreaPointerUp}
          onPointerCancel={handleAreaPointerUp}
        >
          {areaRect ? (
            <div
              className="absolute border border-accent bg-accent/20"
              style={{
                left: areaRect.left,
                top: areaRect.top,
                width: areaRect.width,
                height: areaRect.height
              }}
            />
          ) : null}
        </div>
      ) : null}
      <PdfLoader
        workerSrc={PDF_WORKER_SRC}
        url={pdfUrl}
        beforeLoad={<p className="p-4 text-sm text-muted">{tPdf("loading")}</p>}
        errorMessage={<p className="p-4 text-sm text-muted">{tPdf("error")}</p>}
      >
        {(pdfDocument) => (
          <>
            <PdfDocumentBridge onDocument={setReaderDocument} pdfDocument={pdfDocument} />
            {onOutline ? (
              <OutlineExtractor
                pdfDocument={pdfDocument as unknown as OutlineCapableDocument}
                onOutline={onOutline}
              />
            ) : null}
            <StablePdfHighlighter
              ref={highlighterRef}
              key={documentKey(pdfDocument)}
              pdfDocument={pdfDocument}
              highlights={highlights}
              pdfScaleValue="page-width"
              onScrollChange={noop}
              scrollRef={(scrollTo) => {
                scrollToRef.current = scrollTo;
              }}
              enableAreaSelection={(event) => event.altKey}
              onSelectionFinished={handleSelectionFinished}
              highlightTransform={renderHighlight}
            />
          </>
        )}
      </PdfLoader>
      {hoverPreview && previewEntry ? (
        <div
          data-testid="annotation-hover-preview"
          className="fixed z-30"
          style={{
            left: hoverPreview.left,
            top: hoverPreview.top,
            transform: hoverPreview.below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
            // Padding, not a margin, so the pointer can reach the card without
            // ever leaving a hovered element.
            paddingTop: hoverPreview.below ? PREVIEW_GAP : 0,
            paddingBottom: hoverPreview.below ? 0 : PREVIEW_GAP
          }}
          onMouseEnter={cancelPreviewClose}
          onMouseLeave={schedulePreviewClose}
        >
          <AnnotationPreview annotation={previewEntry.annotation} />
        </div>
      ) : null}
    </div>
  );
}
