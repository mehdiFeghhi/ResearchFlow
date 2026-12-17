// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { GalaxyNeighborhoodDto, GalaxyPaperDto } from "@/lib/galaxy/dto";

const fetchMock = vi.fn();
let reducedMotion = false;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  usePathname: () => "/w/ws-1/galaxy",
  useSearchParams: () => new URLSearchParams()
}));

vi.mock("next-intl", async () => {
  const en = (await import("@/messages/en.json")).default as Record<
    string,
    Record<string, string>
  >;
  return {
    useTranslations:
      (namespace?: string) =>
      (key: string, values?: Record<string, unknown>): string => {
        let text = en[namespace ?? ""]?.[key] ?? key;
        if (values) {
          for (const [name, value] of Object.entries(values)) {
            text = text.split(`{${name}}`).join(String(value));
          }
        }
        return text;
      }
  };
});

import { GalaxyExplorer } from "./galaxy-explorer";
import type { GalaxyOrigin } from "@/lib/galaxy/navigation";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function paper(id: string, overrides: Partial<GalaxyPaperDto> = {}): GalaxyPaperDto {
  return {
    id,
    title: `Paper ${id}`,
    authors: ["Ada Lovelace"],
    year: 2024,
    venue: "NeurIPS",
    citationCount: 10,
    citationCountSource: "openalex",
    abstract: `Abstract ${id}`,
    doi: `10.1000/${id}`,
    arxivId: null,
    source: "openalex",
    externalUrl: null,
    pdfUrl: null,
    inLibrary: true,
    providers: ["openalex"],
    identities: [
      {
        provider: "openalex",
        externalId: `W-${id}`,
        matchMethod: "new_canonical_record",
        confidence: 1,
        doi: `10.1000/${id}`,
        arxivId: null,
        topics: ["Graphs"]
      }
    ],
    topics: ["Graphs"],
    ...overrides
  };
}

function neighborhood(focal: GalaxyPaperDto, neighbor: GalaxyPaperDto, type = "CITES"): GalaxyNeighborhoodDto {
  return {
    workspaceId: "ws-1",
    focalPaperId: focal.id,
    nodes: [focal, neighbor],
    edges: [
      {
        id: `edge-${focal.id}-${neighbor.id}`,
        sourcePaperId: focal.id,
        targetPaperId: neighbor.id,
        type: type as GalaxyNeighborhoodDto["edges"][number]["type"],
        score: type === "CITES" ? null : 0.8,
        sourceProvider: "openalex",
        derivationMethod: "provider_references",
        evidence: { provider: "openalex", method: "embedding_cosine" },
        lastUpdatedAt: "2026-01-01T00:00:00.000Z"
      }
    ],
    providers: [
      {
        id: "INTERNAL",
        slug: "internal",
        nameKey: "providerInternal",
        descriptionKey: "providerInternalDescription",
        homepage: "https://example.test",
        termsUrl: "https://example.test/terms",
        attribution: "ResearchFlow Library",
        license: "Internal",
        capabilities: { search: true, lookup: true, references: false, citations: false, related: false },
        enabled: true,
        available: true,
        reason: null,
        configSource: "default",
        hasWorkspaceCredential: false,
        hasEnvironmentCredential: false,
        cache: { persistentAllowed: false, persistentEnabled: false, ttlHours: 24 },
        licenseAcknowledgementRequired: false,
        licenseAcknowledged: true
      },
      {
        id: "OPENALEX",
        slug: "openalex",
        nameKey: "providerOpenAlex",
        descriptionKey: "providerOpenAlexDescription",
        homepage: "https://openalex.org",
        termsUrl: "https://docs.openalex.org",
        attribution: "OpenAlex (OurResearch)",
        license: "CC0 data; API terms apply.",
        capabilities: { search: true, lookup: true, references: true, citations: true, related: true },
        enabled: true,
        available: true,
        reason: null,
        configSource: "environment",
        hasWorkspaceCredential: false,
        hasEnvironmentCredential: false,
        cache: { persistentAllowed: true, persistentEnabled: true, ttlHours: 24 },
        licenseAcknowledgementRequired: false,
        licenseAcknowledged: true
      }
    ],
    pendingTasks: [],
    recentTasks: [],
    derivedAt: "2026-01-01T00:00:00.000Z"
  };
}

const paperA = paper("paper-a");
const paperB = paper("paper-b", {
  title: "Related Paper B",
  authors: ["Grace Hopper"],
  year: 2021,
  venue: "ICML",
  citationCount: 3,
  providers: ["crossref"],
  inLibrary: false,
  identities: []
});
const paperC = paper("paper-c", {
  title: "Discovered Paper C",
  authors: ["Alan Turing"],
  year: 2025,
  venue: "DiscoveryConf",
  inLibrary: false,
  identities: []
});

function mockFetch() {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("/galaxy/expand") && method === "POST") {
      return jsonResponse({ queued: false, reason: "no_external_sources", paperId: "paper-a" });
    }
    if (url.includes("/galaxy/search") && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { scope: string };
      if (body.scope === "scholarly") {
        return jsonResponse({
          scope: "scholarly",
          query: "discovered",
          results: [
            {
              provider: "openalex",
              externalId: "W-paper-c",
              title: "Discovered Paper C",
              authors: ["Alan Turing"],
              year: 2025,
              venue: "DiscoveryConf",
              doi: "10.1000/paper-c",
              arxivId: null,
              citationCount: 0,
              url: null,
              isInLibrary: false,
              paperId: null,
              attribution: "OpenAlex (OurResearch)"
            }
          ],
          providerErrors: [{ provider: "crossref", code: "RATE_LIMITED" }]
        });
      }
      return jsonResponse({ scope: "library", query: "x", results: [], providerErrors: [] });
    }
    if (url.includes("/galaxy/resolve") && method === "POST") {
      return jsonResponse({
        ok: true,
        paperId: "paper-c",
        created: true,
        matchMethod: "new_canonical_record",
        confidence: 1
      });
    }
    if (url.includes("/galaxy/save") && method === "POST") {
      return jsonResponse({ ok: true, saved: true, duplicate: false });
    }
    if (url.includes("/galaxy/providers")) {
      return jsonResponse({ providers: neighborhood(paperA, paperB).providers, canManage: true });
    }
    if (url.includes("/galaxy/sessions")) {
      return jsonResponse({ sessions: [] });
    }
    if (url.includes("/galaxy?paperId=paper-b")) {
      return jsonResponse(neighborhood(paperB, paperC, "SEMANTIC_SIMILARITY"));
    }
    if (url.includes("/galaxy?paperId=paper-c")) {
      return jsonResponse(neighborhood(paperC, paperA));
    }
    if (url.includes("/galaxy?paperId=paper-a")) {
      return jsonResponse(neighborhood(paperA, paperB));
    }
    return jsonResponse({ error: "not found" }, 404);
  });
}

function renderExplorer(overrides: Partial<React.ComponentProps<typeof GalaxyExplorer>> = {}) {
  const origin: GalaxyOrigin = { source: "library", query: "time=month" };
  return render(
    <GalaxyExplorer
      autoExpand={false}
      enteredFromPortal={false}
      initialPaperId="paper-a"
      origin={origin}
      returnHref="/library?time=month"
      workspaceId="ws-1"
      workspaceWritable
      {...overrides}
    />
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  reducedMotion = false;
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reducedMotion,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  }));
  window.sessionStorage.clear();
  mockFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.dir = "ltr";
});

describe("GalaxyExplorer", () => {
  it("renders the fallback galaxy, selects nodes, explains relationships and preserves return context", async () => {
    renderExplorer();
    await waitFor(() => expect(screen.getByTestId("galaxy-node-paper-a")).toBeTruthy());
    expect(screen.getByTestId("galaxy-fallback")).toBeTruthy();
    const fallbackSvg = screen.getByTestId("galaxy-fallback").querySelector("svg");
    expect(fallbackSvg?.getAttribute("role")).toBe("group");
    expect(fallbackSvg?.getAttribute("aria-label")).toContain("Paper paper-a");
    const focalNode = screen.getByTestId("galaxy-node-paper-a");
    expect(focalNode.querySelector("[data-galaxy-document-glyph]")).toBeTruthy();
    expect(focalNode.querySelector("circle")).toBeNull();
    expect(screen.getByTestId("galaxy-node-paper-b").querySelector("[data-galaxy-document-glyph]")).toBeTruthy();
    expect(screen.getByTestId("galaxy-focal-title").textContent).toContain("Paper paper-a");
    const returnLink = screen.getByTestId("galaxy-return");
    expect(returnLink.getAttribute("href")).toBe("/library?time=month");
    expect(returnLink.textContent).toContain("Return to Library");

    // Select a connected paper from the accessible list.
    fireEvent.click(screen.getByTestId("galaxy-list-node-paper-b"));
    const inspector = screen.getByTestId("galaxy-inspector");
    expect(within(inspector).getByTestId("galaxy-inspector-title").textContent).toContain(
      "Related Paper B"
    );
    expect(within(inspector).getByText("Cites this paper")).toBeTruthy();
    expect(within(inspector).getByTestId("galaxy-inspector-save")).toBeTruthy();

    // Save discovered/canonical paper into Library through the existing workflow.
    fireEvent.click(within(inspector).getByTestId("galaxy-inspector-save"));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/w/ws-1/galaxy/save", expect.objectContaining({ method: "POST" }))
    );
    await waitFor(() =>
      expect(within(screen.getByTestId("galaxy-inspector")).getByText("Saved to Library")).toBeTruthy()
    );

    // Expand neighborhood uses the async task API and handles no-provider gracefully.
    fireEvent.click(screen.getByTestId("galaxy-expand-REFERENCES"));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/w/ws-1/galaxy/expand", expect.objectContaining({ method: "POST" }))
    );
    await waitFor(() =>
      expect(screen.getByTestId("galaxy-notice").textContent).toContain("No new verified connections")
    );
  });

  it("navigates between papers inside the Galaxy without leaving the environment", async () => {
    renderExplorer();
    await screen.findByTestId("galaxy-node-paper-a");
    fireEvent.click(screen.getByTestId("galaxy-list-node-paper-b"));
    const inspector = screen.getByTestId("galaxy-inspector");
    fireEvent.click(within(inspector).getByTestId("galaxy-inspector-explore"));
    await waitFor(() =>
      expect(screen.getByTestId("galaxy-explorer").getAttribute("data-paper-id")).toBe("paper-b")
    );
    await waitFor(() => expect(screen.getByTestId("galaxy-list-node-paper-c")).toBeTruthy());
    expect(screen.getByTestId("galaxy-inspector-title").textContent).toContain("Related Paper B");
    fireEvent.click(screen.getByTestId("galaxy-list-node-paper-c"));
    expect(screen.getByTestId("galaxy-inspector-title").textContent).toContain("Discovered Paper C");
  });

  it("supports searching the current graph, the Library and the scholarly catalog", async () => {
    renderExplorer();
    await screen.findByTestId("galaxy-node-paper-a");
    fireEvent.click(screen.getByTestId("galaxy-tab-search"));
    const input = screen.getByTestId("galaxy-search-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Related" } });
    const graphResult = await screen.findByTestId("galaxy-graph-result-paper-b");
    fireEvent.click(graphResult);
    expect(screen.getByTestId("galaxy-inspector-title").textContent).toContain("Related Paper B");

    // Scholarly catalog search resolves a provider record and focuses its canonical paper.
    fireEvent.click(screen.getByTestId("galaxy-tab-search"));
    fireEvent.change(screen.getByTestId("galaxy-search-input"), {
      target: { value: "discovered" }
    });
    fireEvent.click(screen.getByTestId("galaxy-search-scope-scholarly"));
    fireEvent.click(screen.getByTestId("galaxy-search-submit"));
    await screen.findByTestId("galaxy-search-result-openalex-W-paper-c");
    expect(screen.getByText(/Some scholarly sources were unavailable/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("galaxy-search-result-openalex-W-paper-c"));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/w/ws-1/galaxy/resolve",
        expect.objectContaining({ method: "POST" })
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId("galaxy-explorer").getAttribute("data-paper-id")).toBe("paper-c")
    );
  });

  it("filters relationships and papers and reports hidden counts", async () => {
    renderExplorer();
    await screen.findByTestId("galaxy-node-paper-a");
    fireEvent.click(screen.getByTestId("galaxy-tab-filters"));
    fireEvent.click(screen.getByTestId("galaxy-filter-type-CITES"));
    await waitFor(() => expect(screen.queryByTestId("galaxy-node-paper-b")).toBeNull());
    expect(screen.getByTestId("galaxy-explorer").textContent).toContain("hidden by filters");
    fireEvent.click(screen.getByTestId("galaxy-clear-filters"));
    await waitFor(() => expect(screen.getByTestId("galaxy-node-paper-b")).toBeTruthy());
    fireEvent.change(screen.getByTestId("galaxy-filter-author"), { target: { value: "hopper" } });
    expect(screen.queryByTestId("galaxy-node-paper-b")).toBeTruthy();
    fireEvent.change(screen.getByTestId("galaxy-filter-year-min"), { target: { value: "2024" } });
    await waitFor(() => expect(screen.queryByTestId("galaxy-node-paper-b")).toBeNull());
  });

  it("supports keyboard shortcuts and camera history controls", async () => {
    renderExplorer();
    await screen.findByTestId("galaxy-node-paper-a");
    fireEvent.keyDown(window, { key: "/" });
    await waitFor(() => expect(screen.getByTestId("galaxy-tab-search").getAttribute("aria-selected")).toBe("true"));
    fireEvent.click(screen.getByTestId("galaxy-tab-list"));
    fireEvent.click(screen.getByTestId("galaxy-list-node-paper-b"));
    expect(screen.getByTestId("galaxy-inspector-close")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("galaxy-inspector")).toBeNull());
    const cameraBack = screen.getByTestId("galaxy-camera-back") as HTMLButtonElement;
    // Focus dispatch happens on keyboard F and pushes a camera snapshot from fallback.
    fireEvent.keyDown(window, { key: "f" });
    await waitFor(() => expect((screen.getByTestId("galaxy-camera-back") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(cameraBack);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });

  it("respects reduced motion and renders RTL-safe structure", async () => {
    reducedMotion = true;
    document.documentElement.dir = "rtl";
    renderExplorer({ enteredFromPortal: true });
    await screen.findByTestId("galaxy-node-paper-a");
    expect(screen.getByTestId("galaxy-explorer").className).not.toContain("galaxy-enter");
    expect(screen.getByTestId("galaxy-return").querySelector("span")?.className).toContain("rtl:rotate-180");
    expect(screen.getByTestId("galaxy-explorer").className).toContain("fixed inset-0");
  });

  it("shows an accessible error state for unavailable papers", async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ error: "forbidden" }, 404));
    renderExplorer({ initialPaperId: "secret" });
    await waitFor(() =>
      expect(screen.getByText("Paper not found")).toBeTruthy()
    );
    expect(screen.getByRole("alert").textContent).toContain("Paper not found");
    expect(screen.getByTestId("galaxy-return")).toBeTruthy();
  });

  it("announces the classical-atlas loading state while the neighborhood is pending", async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );
    renderExplorer();
    expect(screen.getByRole("status").textContent).toContain("Charting the galaxy");
    resolveFetch?.(jsonResponse(neighborhood(paperA, paperB)));
    await waitFor(() => expect(screen.getByTestId("galaxy-node-paper-a")).toBeTruthy());
  });

  it("starts from search when entered directly without a paper", async () => {
    renderExplorer({ initialPaperId: null, origin: { source: "direct" }, returnHref: "/library" });
    expect(screen.getByText("Start with a paper")).toBeTruthy();
    expect(screen.getByTestId("galaxy-search-panel")).toBeTruthy();
    expect(screen.getByTestId("galaxy-return").textContent).toContain("Back to Library");
  });
});
