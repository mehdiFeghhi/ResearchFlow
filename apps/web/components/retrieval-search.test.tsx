// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { toastSuccess, toastError, fetchMock } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  fetchMock: vi.fn()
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

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  )
}));

vi.mock("./toast", () => ({
  toast: { success: toastSuccess, error: toastError }
}));

import { RetrievalSearch } from "./retrieval-search";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    chunkId: "chunk-1",
    paper: { id: "paper-1", title: "Alpha Paper" },
    pageNumber: 3,
    endPage: 3,
    sectionPath: "Methods",
    blockKind: "PARAGRAPH",
    text: "Graph retrieval canonical evidence.",
    textTruncated: false,
    retrieval: "both",
    citation: {
      locator: { pageNumber: 3, endPage: 3, pageRange: { from: 3, to: 3 } },
      section: { path: "Methods" }
    },
    ...overrides
  };
}

function page(overrides: Record<string, unknown> = {}) {
  return {
    scope: { kind: "workspace", id: null },
    query: "graph",
    retrieval: {
      mode: "hybrid",
      degraded: [],
      coverage: {
        scope: { authorizedPapers: 1, complete: true },
        dense: { eligibleDocuments: 1, coveredDocuments: 1, status: "full" }
      }
    },
    pagination: {
      limit: 10,
      hasMore: false,
      nextCursor: null,
      window: { truncated: false }
    },
    items: [item()],
    ...overrides
  };
}

const PROPS = {
  workspaceId: "ws-1",
  projects: [{ id: "proj-1", name: "Project One" }],
  papers: [{ id: "paper-1", title: "Alpha Paper" }]
};

function renderSearch() {
  return render(<RetrievalSearch {...PROPS} />);
}

async function submit(query: string) {
  fireEvent.change(screen.getByLabelText("Query"), { target: { value: query } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("M6 retrieval search UI", () => {
  it("searches the whole workspace through the canonical retrieval API", async () => {
    fetchMock.mockResolvedValue(jsonResponse(page()));

    renderSearch();
    await submit("graph");

    await waitFor(() => expect(screen.getByTestId("search-results")).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/w/ws-1/retrieval/v2");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      scope: "workspace",
      query: "graph",
      limit: 10
    });
    expect(screen.getByTestId("result-paper-link").getAttribute("href")).toBe(
      "/papers/paper-1?from=search&page=3"
    );
    expect(screen.getByTestId("result-text").textContent).toContain(
      "Graph retrieval canonical evidence."
    );
    expect(screen.getByTestId("result-page").textContent).toContain("3");
    expect(screen.getByTestId("result-section").textContent).toContain("Methods");
  });

  it("renders an empty state without inventing results", async () => {
    fetchMock.mockResolvedValue(jsonResponse(page({ items: [] })));

    renderSearch();
    await submit("nothing matches");

    await waitFor(() => expect(screen.getByTestId("search-empty")).toBeTruthy());
    expect(screen.queryByTestId("search-result")).toBeNull();
  });

  it("maps a safe API error code to a user-facing message", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "Retrieval is temporarily unavailable.", code: "RETRIEVAL_UNAVAILABLE" }, 503)
    );

    renderSearch();
    await submit("graph");

    await waitFor(() => expect(screen.getByTestId("search-error")).toBeTruthy());
    expect(screen.getByTestId("search-error").textContent).toContain(
      "Search is temporarily unavailable."
    );
  });

  it("requires a target for project scope and sends scopeId", async () => {
    fetchMock.mockResolvedValue(jsonResponse(page()));

    renderSearch();
    fireEvent.change(screen.getByLabelText("Scope"), { target: { value: "project" } });
    fireEvent.change(screen.getByLabelText("Query"), { target: { value: "graph" } });

    // No target chosen: the action stays disabled and nothing is sent.
    expect((screen.getByRole("button", { name: "Search" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Project"), { target: { value: "proj-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({
      scope: "project",
      scopeId: "proj-1"
    });
  });

  it("appends the next cursor page without reordering", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          page({
            pagination: { limit: 10, hasMore: true, nextCursor: "cursor-2", window: { truncated: false } }
          })
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          page({
            items: [item({ chunkId: "chunk-2", text: "Second page evidence." })],
            pagination: { limit: 10, hasMore: false, nextCursor: null, window: { truncated: false } }
          })
        )
      );

    renderSearch();
    await submit("graph");
    await waitFor(() => expect(screen.getByTestId("search-results")).toBeTruthy());

    fireEvent.click(screen.getByTestId("search-load-more"));
    await waitFor(() => expect(screen.getAllByTestId("search-result")).toHaveLength(2));

    const [, init] = fetchMock.mock.calls[1]!;
    expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ cursor: "cursor-2" });
    expect(screen.getAllByTestId("search-result")[0]!.textContent).toContain(
      "Graph retrieval canonical evidence."
    );
  });

  it("saves an evidence note anchored to the canonical page and excerpt", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(page()))
      .mockResolvedValueOnce(jsonResponse({ comment: { id: "comment-1" } }, 201));

    renderSearch();
    await submit("graph");
    await waitFor(() => expect(screen.getByTestId("search-results")).toBeTruthy());

    fireEvent.click(screen.getByTestId("result-save-evidence"));
    fireEvent.change(screen.getByLabelText("Evidence note"), {
      target: { value: "This is the key result." }
    });
    fireEvent.click(screen.getByTestId("evidence-save"));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe("/api/papers/paper-1/comments");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      body: "This is the key result.",
      pageNumber: 3,
      quotedText: "Graph retrieval canonical evidence."
    });
    expect(screen.getByTestId("result-save-evidence").textContent).toContain("Evidence saved");
  });

  it("surfaces a failed evidence save without claiming success", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(page()))
      .mockResolvedValueOnce(jsonResponse({ error: "Paper not found" }, 404));

    renderSearch();
    await submit("graph");
    await waitFor(() => expect(screen.getByTestId("search-results")).toBeTruthy());

    fireEvent.click(screen.getByTestId("result-save-evidence"));
    fireEvent.change(screen.getByLabelText("Evidence note"), {
      target: { value: "note" }
    });
    fireEvent.click(screen.getByTestId("evidence-save"));

    await waitFor(() => expect(screen.getByTestId("evidence-error")).toBeTruthy());
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("shows coverage and degradation signals without exposing internals", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        page({
          retrieval: {
            mode: "lexical",
            degraded: [{ code: "dense-unavailable", retriever: "dense" }],
            coverage: {
              scope: { authorizedPapers: 1001, complete: false },
              dense: { eligibleDocuments: 3, coveredDocuments: 1, status: "partial" }
            }
          }
        })
      )
    );

    renderSearch();
    await submit("graph");

    await waitFor(() => expect(screen.getByTestId("degraded-dense")).toBeTruthy());
    expect(screen.getByTestId("coverage-partial")).toBeTruthy();
    expect(screen.getByTestId("coverage-truncated")).toBeTruthy();
  });
});
