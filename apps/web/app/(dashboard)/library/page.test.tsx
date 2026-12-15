import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (href: string) => {
    throw new Error(`REDIRECT:${href}`);
  }
}));

vi.mock("@/lib/workspace-context", () => ({
  getWorkspaceContext: async () => ({
    ok: true,
    user: { id: "user-1", email: "member@example.test", name: "Member" },
    workspaceId: "ws-1",
    workspace: { id: "ws-1", name: "Systems Lab", status: "ACTIVE", deletedAt: null },
    role: "member",
    membership: { id: "m-1", workspaceId: "ws-1", userId: "user-1", role: "member", status: "ACTIVE" },
    writable: true,
    source: "session"
  })
}));

vi.mock("@/lib/topic-service", () => ({
  listTopics: async () => [],
  getTopicSubtreeIds: async () => []
}));
vi.mock("@/lib/projects", () => ({ listProjects: async () => [] }));
vi.mock("@paper-viewer/db", () => ({ prisma: {} }));

vi.mock("@/components/paper-upload-form", () => ({
  PaperUploadForm: () => <div data-testid="upload" />
}));
vi.mock("@/components/view-mode-toggle", () => ({
  ViewModeToggle: () => <div data-testid="view-mode" />
}));
vi.mock("@/components/library-search", () => ({
  LibrarySearch: () => <input data-testid="library-search" />
}));
vi.mock("@/components/filter-dropdown", () => ({
  FilterDropdown: ({
    prefix,
    options
  }: {
    prefix: string;
    options: Array<{ value: string; label: string; href: string; count?: number }>;
  }) => (
    <div data-testid={`filter-${prefix}`}>
      {options.map((option) => (
        <a key={option.value || "__all"} href={option.href}>
          {option.label}
          {option.count === undefined ? "" : ` (${option.count})`}
        </a>
      ))}
    </div>
  )
}));
vi.mock("@/components/label-chip", () => ({
  LabelChip: ({ name }: { name: string }) => <span data-testid="label">{name}</span>
}));
vi.mock("@/components/topic-chip", () => ({
  TopicChip: ({ topic }: { topic: string }) => <span data-testid="topic">{topic}</span>
}));
vi.mock("@/components/more-topics", () => ({
  MoreTopics: () => <div data-testid="more-topics" />
}));
vi.mock("@/components/library-remove-button", () => ({
  LibraryRemoveButton: () => <div data-testid="library-remove-button" />
}));
vi.mock("@/components/shell/inspector", () => ({
  InspectButton: () => <div data-testid="inspect-button" />
}));

vi.mock("@/lib/library-catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/library-catalog")>();
  return { ...actual, listLibraryCatalog: vi.fn() };
});

import LibraryPage from "./page";
import LibraryLoading from "./loading";
import { listLibraryCatalog } from "@/lib/library-catalog";

const listMock = vi.mocked(listLibraryCatalog);

function emptyResult(overrides: Record<string, unknown> = {}) {
  return {
    ok: true as const,
    rows: [],
    total: 0,
    page: 1,
    pageSize: 20,
    pageCount: 1,
    firstIndex: 0,
    lastIndex: 0,
    hasAnyReadable: true,
    categoryFacets: [{ value: "PAPER" as const, count: 1 }],
    stateFacets: [
      { value: "ACTIVE" as const, count: 1 },
      { value: "ARCHIVED" as const, count: 0 }
    ],
    labelFacets: [],
    projectFacets: [],
    saverFacets: [],
    canonicalTopicFacets: [],
    legacyTagFacets: [],
    sourceFacets: [{ value: "manual", label: "Manual upload", count: 1, sort: { kind: "manual" as const } }],
    ...overrides
  };
}

function row() {
  return {
    resourceId: "res-1",
    paperId: "paper-1",
    title: "A Catalog Resource",
    authors: ["Ada Lovelace"],
    publicationYear: 2025,
    category: "PAPER" as const,
    state: "ACTIVE" as const,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    hasPdf: true,
    arxivId: null,
    source: { kind: "manual" as const },
    ownerName: "Member",
    savedBy: { id: "user-1", name: "Member", email: "member@example.test" },
    project: null,
    topics: [],
    legacyTags: [],
    labels: [],
    readingState: "new" as const,
    canManage: true
  };
}

async function renderPage(params: Record<string, string> = {}) {
  return renderToStaticMarkup(
    await LibraryPage({ searchParams: Promise.resolve(params) })
  );
}

describe("L1a-05 Library page", () => {
  beforeEach(() => {
    listMock.mockReset();
  });

  it("renders workspace context, resource metadata and a detail link", async () => {
    listMock.mockResolvedValue(emptyResult({ rows: [row()], total: 1 }) as never);
    const html = await renderPage();

    expect(html).toContain("workspaceContext");
    expect(html).toContain("Systems Lab");
    expect(html).toContain("A Catalog Resource");
    expect(html).toContain("Ada Lovelace");
    expect(html).toContain("2025");
    expect(html).toContain('href="/library/res-1"');
    expect(html).toContain('href="/library/res-1/manage"');
    expect(html).toContain("manageResourceLabel");
    expect(html).toContain("openResourceLabel");
    expect(html).toContain("resourceCount");
  });

  it("offers removal only for an active resource the viewer may manage", async () => {
    listMock.mockResolvedValue(emptyResult({ rows: [row()], total: 1 }) as never);
    const manageable = await renderPage();
    expect(manageable).toContain('data-testid="library-remove-button"');

    listMock.mockResolvedValue(
      emptyResult({ rows: [{ ...row(), state: "ARCHIVED" }], total: 1 }) as never
    );
    const archived = await renderPage({ resourceState: "ARCHIVED" });
    expect(archived).not.toContain('data-testid="library-remove-button"');

    listMock.mockResolvedValue(
      emptyResult({ rows: [{ ...row(), canManage: false }], total: 1 }) as never
    );
    const readOnly = await renderPage();
    expect(readOnly).not.toContain('data-testid="library-remove-button"');
  });

  it("passes search, category and shelf filters into the authorized query", async () => {
    listMock.mockResolvedValue(emptyResult() as never);
    await renderPage({ q: "graph", category: "PAPER", resourceState: "ARCHIVED" });

    expect(listMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: "graph",
        category: "PAPER",
        shelf: "ARCHIVED",
        page: 1
      })
    );
  });

  it("renders category and shelf filter links without dropping the search", async () => {
    listMock.mockResolvedValue(
      emptyResult({
        categoryFacets: [
          { value: "PAPER", count: 1 },
          { value: "BOOK", count: 2 }
        ]
      }) as never
    );
    const html = await renderPage({ q: "graph", category: "PAPER" });

    expect(html).toContain("categoryFilterLabel");
    expect(html).toContain("shelfFilterLabel");
    expect(html).toContain('href="/library?category=BOOK');
    expect(html).toContain('href="/library?category=PAPER&amp;resourceState=ARCHIVED');
    expect(html).toContain("q=graph");
  });

  it("renders a clear category empty state", async () => {
    listMock.mockResolvedValue(
      emptyResult({ hasAnyReadable: true, categoryFacets: [] }) as never
    );
    const html = await renderPage({ category: "PAPER" });
    expect(html).toContain("emptyCategory");
    expect(html).toContain("clearFilters");
  });

  it("renders the loading state", async () => {
    const html = renderToStaticMarkup(await LibraryLoading());
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="loading"');
    expect(html).toContain("skeleton");
  });

  it("renders the archived empty state and pagination", async () => {
    listMock.mockResolvedValue(
      emptyResult({
        total: 45,
        page: 2,
        pageCount: 3,
        firstIndex: 20,
        lastIndex: 40,
        rows: [row()]
      }) as never
    );
    const html = await renderPage({ resourceState: "ARCHIVED" });
    expect(html).toContain("pageRange");
    expect(html).toContain("previousPage");
    expect(html).toContain("nextPage");
    expect(html).toContain("page=3");
  });
});
