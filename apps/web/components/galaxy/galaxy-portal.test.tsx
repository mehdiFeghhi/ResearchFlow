// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { GalaxyNeighborhoodDto } from "@/lib/galaxy/dto";

const routerPush = vi.fn();
const fetchMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
  usePathname: () => "/library",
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

import { GalaxyPortal, PaperGalaxyPortal } from "./galaxy-portal";
import { markPortalEntry, consumePortalEntry } from "./session-state";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function neighborhood(): GalaxyNeighborhoodDto {
  return {
    workspaceId: "ws-1",
    focalPaperId: "paper-a",
    nodes: [
      {
        id: "paper-a",
        title: "Focal Paper A",
        authors: ["Ada Lovelace"],
        year: 2024,
        venue: "NeurIPS",
        citationCount: 12,
        citationCountSource: "openalex",
        abstract: "Focal abstract",
        doi: "10.1000/a",
        arxivId: null,
        source: "openalex",
        externalUrl: null,
        pdfUrl: null,
        inLibrary: true,
        providers: ["openalex"],
        identities: [],
        topics: []
      },
      {
        id: "paper-b",
        title: "Related Paper B",
        authors: ["Grace Hopper"],
        year: 2022,
        venue: "ICML",
        citationCount: 4,
        citationCountSource: "crossref",
        abstract: "Related abstract",
        doi: null,
        arxivId: null,
        source: "crossref",
        externalUrl: null,
        pdfUrl: null,
        inLibrary: false,
        providers: ["crossref"],
        identities: [],
        topics: []
      }
    ],
    edges: [
      {
        id: "edge-1",
        sourcePaperId: "paper-b",
        targetPaperId: "paper-a",
        type: "CITES",
        score: null,
        sourceProvider: "openalex",
        derivationMethod: "provider_references",
        evidence: { provider: "openalex" },
        lastUpdatedAt: "2026-01-01T00:00:00.000Z"
      }
    ],
    providers: [],
    pendingTasks: [],
    recentTasks: [],
    derivedAt: "2026-01-01T00:00:00.000Z"
  };
}

beforeEach(() => {
  fetchMock.mockReset();
  routerPush.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("GalaxyPortal", () => {
  it("renders a live miniature graph, reveals info on focus/hover and inspects on click", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(neighborhood()));
    render(
      <GalaxyPortal
        origin={{ source: "library", query: "time=month" }}
        paperId="paper-a"
        workspaceId="ws-1"
      />
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/w/ws-1/galaxy?paperId=paper-a&portal=1&limit=6",
      expect.anything()
    );
    expect(screen.getByTestId("galaxy-portal")).toBeTruthy();
    const focal = await screen.findByTestId("portal-focal-node");
    const neighbor = screen.getByTestId("portal-neighbor-node");
    expect(focal.querySelector("[data-galaxy-document-glyph]")).toBeTruthy();
    expect(focal.querySelector("circle")).toBeNull();
    expect(neighbor.querySelector("[data-galaxy-document-glyph]")).toBeTruthy();
    expect(neighbor.querySelector("circle")).toBeNull();
    expect(neighbor.getAttribute("aria-label")).toContain("Related Paper B");
    // Hover reveals paper info.
    fireEvent.mouseEnter(neighbor);
    expect(screen.getByText("Related Paper B")).toBeTruthy();
    // Explains the relationship relative to the focal paper.
    expect(screen.getByText("Cites this paper")).toBeTruthy();
    // Clicking inspects (keeps information visible without navigating away).
    fireEvent.click(neighbor);
    expect(routerPush).not.toHaveBeenCalled();

    const enter = screen.getByRole("link", { name: "Enter Galaxy" });
    expect(enter.getAttribute("href")).toContain("/w/ws-1/galaxy?");
    expect(enter.getAttribute("href")).toContain("paperId=paper-a");
    expect(enter.getAttribute("href")).toContain("origin=library");
    expect(enter.getAttribute("href")).toContain("returnQuery=time%3Dmonth");
    expect(enter.getAttribute("href")).toContain("portal=1");
    const expandLink = screen.getByRole("link", { name: "Expand in Galaxy" });
    expect(expandLink.getAttribute("href")).toContain("expand=1");

    // Enter key on the focal node enters the full Galaxy.
    fireEvent.keyDown(focal, { key: "Enter" });
    expect(routerPush).toHaveBeenCalledWith(expect.stringContaining("/w/ws-1/galaxy?"));
    expect(consumePortalEntry()).toBe(true);
  });

  it("handles provider/network failure gracefully and retries", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "down" }, 503))
      .mockResolvedValueOnce(jsonResponse(neighborhood()));
    render(
      <GalaxyPortal origin={{ source: "direct" }} paperId="paper-a" workspaceId="ws-1" />
    );
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/temporarily unavailable/i)).toBeTruthy();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByTestId("portal-focal-node")).toBeTruthy());
  });

  it("uses the remembered validated Library query for paper-page origin", async () => {
    window.sessionStorage.setItem("rf:library-query:v1", "time=week&q=graph&redirect=https://evil.test");
    fetchMock.mockResolvedValueOnce(jsonResponse(neighborhood()));
    render(<PaperGalaxyPortal from="library" paperId="paper-a" workspaceId="ws-1" />);
    await screen.findByTestId("portal-focal-node");
    const enter = screen.getByRole("link", { name: "Enter Galaxy" });
    await waitFor(() =>
      expect(enter.getAttribute("href")).toContain("returnQuery=time%3Dweek%26q%3Dgraph")
    );
    expect(enter.getAttribute("href")).not.toContain("evil");
  });
});
