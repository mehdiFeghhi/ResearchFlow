// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fetchMock = vi.fn();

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

import { PaperProcessingStatus } from "./paper-processing-status";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const ready = {
  documentId: "d-1",
  paperId: "p-1",
  usable: true,
  state: "READY",
  currentVersion: { id: "v-3", version: 3, status: "READY" },
  latestVersion: { id: "v-3", version: 3, status: "READY" },
  latestExtractionRun: null,
  activeExtractionRun: null,
  activeChunkSet: null,
  latestTask: null,
  embedding: null,
  permissions: { canReprocess: true }
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PaperProcessingStatus", () => {
  it("shows the ready state, current version and an authorized reprocess action", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(ready));

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Ready");
    });
    expect(screen.getByTestId("current-version").textContent).toContain("Current v3");
    expect(screen.getByTestId("reprocess-button")).toBeTruthy();
  });

  it("prevents duplicate submission and refreshes the canonical status after reprocessing", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(ready))
      .mockResolvedValueOnce(jsonResponse({ ok: true, state: "QUEUED" }, 202))
      .mockResolvedValueOnce(
        jsonResponse({
          ...ready,
          usable: true,
          state: "READY",
          currentVersion: { id: "v-3", version: 3, status: "READY" },
          latestVersion: { id: "v-4", version: 4, status: "PROCESSING" },
          latestExtractionRun: { status: "RUNNING" },
          latestTask: { status: "RUNNING" }
        })
      );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    const button = await screen.findByTestId("reprocess-button");
    fireEvent.click(button);

    // F-01 — the usable current version stays READY while the newer attempt is
    // processing; the newer attempt remains visible and blocks duplicate work.
    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Ready");
    });
    expect(screen.getByTestId("current-version").textContent).toContain("Current v3");
    expect(screen.getByText("Latest v4")).toBeTruthy();
    expect((screen.getByTestId("reprocess-button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps failed and no-text states distinct", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        usable: false,
        state: "FAILED",
        currentVersion: null,
        latestVersion: { id: "v-1", version: 1, status: "FAILED" }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);
    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Failed");
    });
    expect(screen.getByTestId("processing-failed-hint").textContent).toContain(
      "Latest attempt failed. The previous version remains usable."
    );

    cleanup();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        usable: false,
        state: "NO_EXTRACTABLE_TEXT",
        currentVersion: null,
        latestVersion: { id: "v-1", version: 1, status: "NO_EXTRACTABLE_TEXT" }
      })
    );
    render(<PaperProcessingStatus paperId="p-2" workspaceId="ws-1" canReprocess />);
    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("No text");
    });
    expect(screen.getByTestId("processing-no-text-hint").textContent).toContain(
      "No extractable text"
    );
  });

  it("keeps a usable current version READY while surfacing a failed newer attempt", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        usable: true,
        state: "READY",
        currentVersion: { id: "v-3", version: 3, status: "READY" },
        latestVersion: { id: "v-4", version: 4, status: "FAILED" },
        latestExtractionRun: { status: "FAILED" },
        latestTask: { status: "FAILED" }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Ready");
    });
    expect(screen.getByTestId("current-version").textContent).toContain("Current v3");
    expect(screen.getByText("Latest v4")).toBeTruthy();
    expect(screen.getByTestId("processing-failed-hint")).toBeTruthy();
  });

  it("keeps a usable current version READY while surfacing a newer no-text attempt", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        usable: true,
        state: "READY",
        currentVersion: { id: "v-3", version: 3, status: "READY" },
        latestVersion: { id: "v-4", version: 4, status: "NO_EXTRACTABLE_TEXT" },
        latestExtractionRun: { status: "SUCCEEDED" },
        latestTask: { status: "COMPLETED" }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Ready");
    });
    expect(screen.getByTestId("current-version").textContent).toContain("Current v3");
    expect(screen.getByTestId("processing-no-text-hint")).toBeTruthy();
  });

  it("hides the reprocess action when the viewer is not authorized", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...ready, permissions: { canReprocess: false } }));

    render(
      <PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess={false} />
    );
    await waitFor(() => {
      expect(screen.getByTestId("processing-badge")).toBeTruthy();
    });
    expect(screen.queryByTestId("reprocess-button")).toBeNull();
  });

  it("distinguishes searchable from merely extracted", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        embedding: {
          activeGenerationId: "gen-1",
          status: "READY",
          configFingerprint: "fp",
          expectedChunks: 3,
          embeddedChunks: 3,
          syncedChunks: 3,
          current: true
        }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    const embedding = await screen.findByTestId("processing-embedding");
    expect(embedding.textContent).toContain("Searchable");
    expect(embedding.getAttribute("data-state")).toBe("embeddingReady");
  });

  it("shows indexing progress while embedding is pending", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        embedding: {
          activeGenerationId: "gen-1",
          status: "EMBEDDING",
          configFingerprint: "fp",
          expectedChunks: 10,
          embeddedChunks: 4,
          syncedChunks: 2,
          current: false
        }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    const embedding = await screen.findByTestId("processing-embedding");
    expect(embedding.textContent).toContain("Indexing for search");
    expect(embedding.textContent).toContain("4/10");
    expect(embedding.getAttribute("data-state")).toBe("embeddingPending");
  });

  it("surfaces a failed search index distinctly from a failed extraction", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        embedding: {
          activeGenerationId: "gen-1",
          status: "FAILED",
          configFingerprint: "fp",
          expectedChunks: 10,
          embeddedChunks: 4,
          syncedChunks: 2,
          current: false
        }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    const embedding = await screen.findByTestId("processing-embedding");
    expect(embedding.textContent).toContain("Search indexing failed");
    expect(embedding.getAttribute("data-state")).toBe("embeddingFailed");
    // The extraction badge itself remains Ready.
    expect(screen.getByTestId("processing-badge").textContent).toContain("Ready");
  });

  it("flags a search index that belongs to an older version", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        embedding: {
          activeGenerationId: "gen-1",
          status: "READY",
          configFingerprint: "fp",
          expectedChunks: 3,
          embeddedChunks: 3,
          syncedChunks: 3,
          current: false
        }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    const embedding = await screen.findByTestId("processing-embedding");
    expect(embedding.textContent).toContain("older version");
    expect(embedding.getAttribute("data-state")).toBe("embeddingStale");
  });

  it("does not claim a search state before extraction is usable", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        ...ready,
        usable: false,
        state: "PROCESSING",
        currentVersion: null,
        latestVersion: { id: "v-1", version: 1, status: "PROCESSING" }
      })
    );

    render(<PaperProcessingStatus paperId="p-1" workspaceId="ws-1" canReprocess />);

    await waitFor(() => {
      expect(screen.getByTestId("processing-badge").textContent).toContain("Processing");
    });
    expect(screen.queryByTestId("processing-embedding")).toBeNull();
  });
});
