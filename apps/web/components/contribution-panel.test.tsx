// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ContributionPanel } from "./contribution-panel";
import type { ContributionItem, ContributionPage } from "@/lib/contribution-ui";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string, values?: Record<string, unknown>) => {
      if (namespace === "visibility") {
        if (key === "aria") return `Visibility: ${values?.value}`;
        return key === "personal" ? "Personal" : "Workspace";
      }
      if (key === "resultCount") return `${values?.count ?? 0} results`;
      return namespace ? `${namespace}.${key}` : key;
    },
  useLocale: () => "en"
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  )
}));

function item(overrides: Partial<ContributionItem> = {}): ContributionItem {
  return {
    id: "ann-1",
    artifactType: "annotation",
    paperId: "paper-a",
    paperTitle: "Alpha Paper",
    topicIds: [],
    author: { id: "user-a", name: "Alice" },
    visibility: "WORKSPACE",
    createdAt: "2026-01-10T12:00:00.000Z",
    deepLink: "/papers/paper-a?workspaceId=ws-a&artifact=annotation&artifactId=ann-1",
    replyCount: 0,
    ...overrides
  };
}

function page(items: ContributionItem[]): ContributionPage {
  return { items, nextCursor: null, limit: 50 };
}

function jsonResponse(body: unknown): Response {
  return { ok: true, json: async () => body } as unknown as Response;
}

function contributionUrls(mock: ReturnType<typeof vi.fn>): string[] {
  return mock.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes("/contributions"));
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/topics")) return jsonResponse({ topics: [] });
    if (url.includes("/api/w/ws-b/contributions")) {
      return jsonResponse(
        page([
          item({
            id: "ann-b",
            paperId: "paper-b",
            paperTitle: "Beta Paper",
            author: { id: "user-b", name: "Bob" },
            deepLink: "/papers/paper-b?workspaceId=ws-b&artifact=annotation&artifactId=ann-b"
          })
        ])
      );
    }
    if (url.includes("/api/w/ws-a/contributions")) {
      return jsonResponse(page([item()]));
    }
    return jsonResponse(page([]));
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("P3-T07-2 workspace switch isolation", () => {
  it("discards the previous Workspace's options and selections and never submits them", async () => {
    const view = render(<ContributionPanel workspaceId="ws-a" />);

    // Workspace A has loaded its authorized paper and contributor choices.
    expect(await screen.findByRole("option", { name: "Alpha Paper" })).toBeTruthy();
    expect(await screen.findByRole("option", { name: "Alice" })).toBeTruthy();

    const paper = screen.getByTestId("filter-paper") as HTMLSelectElement;
    const contributor = screen.getByTestId("filter-contributor") as HTMLSelectElement;

    // The member selects filters in Workspace A.
    fireEvent.change(paper, { target: { value: "paper-a" } });
    fireEvent.change(contributor, { target: { value: "user-a" } });

    await waitFor(() => {
      expect(paper.value).toBe("paper-a");
      expect(contributor.value).toBe("user-a");
    });
    await waitFor(() => {
      expect(
        contributionUrls(fetchMock).some(
          (url) =>
            url.includes("/api/w/ws-a/contributions") &&
            url.includes("paperId=paper-a") &&
            url.includes("memberId=user-a")
        )
      ).toBe(true);
    });

    // `router.refresh()` updates the prop without unmounting the page's client tree.
    fetchMock.mockClear();
    view.rerender(<ContributionPanel workspaceId="ws-b" />);

    // The transition render itself must not expose the previous selection.
    expect((screen.getByTestId("filter-paper") as HTMLSelectElement).value).toBe("");
    expect((screen.getByTestId("filter-contributor") as HTMLSelectElement).value).toBe("");
    expect(screen.queryByRole("option", { name: "Alpha Paper" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Alice" })).toBeNull();

    // Workspace B's choices arrive, and nothing from Workspace A survives.
    expect(await screen.findByRole("option", { name: "Beta Paper" })).toBeTruthy();
    expect(await screen.findByRole("option", { name: "Bob" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Alpha Paper" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Alice" })).toBeNull();
    expect(screen.queryByText("Alpha Paper")).toBeNull();

    expect((screen.getByTestId("filter-paper") as HTMLSelectElement).value).toBe("");
    expect((screen.getByTestId("filter-contributor") as HTMLSelectElement).value).toBe("");

    // No Workspace A filter id may be submitted while viewing Workspace B.
    await waitFor(() => {
      expect(contributionUrls(fetchMock).some((url) => url.includes("/api/w/ws-b/contributions"))).toBe(true);
    });
    for (const url of contributionUrls(fetchMock)) {
      expect(url).not.toContain("paper-a");
      expect(url).not.toContain("paperId=");
      expect(url).not.toContain("memberId=");
    }
  });

  it("retains known options within the same Workspace when a reset fetch returns no rows", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/topics")) return jsonResponse({ topics: [] });
      if (url.includes("/api/w/ws-a/contributions") && url.includes("paperId=paper-a")) {
        return jsonResponse(page([]));
      }
      if (url.includes("/api/w/ws-a/contributions")) {
        return jsonResponse(page([item()]));
      }
      return jsonResponse(page([]));
    });

    render(<ContributionPanel workspaceId="ws-a" />);
    expect(await screen.findByRole("option", { name: "Alpha Paper" })).toBeTruthy();

    const paper = screen.getByTestId("filter-paper") as HTMLSelectElement;
    fireEvent.change(paper, { target: { value: "paper-a" } });

    await waitFor(() => {
      expect(contributionUrls(fetchMock).some((url) => url.includes("paperId=paper-a"))).toBe(true);
    });
    expect(await screen.findByTestId("contribution-empty")).toBeTruthy();

    // The zero-result reset must not erase the already-authorized choice.
    expect(screen.getByRole("option", { name: "Alpha Paper" })).toBeTruthy();
    expect(paper.value).toBe("paper-a");
  });
});
