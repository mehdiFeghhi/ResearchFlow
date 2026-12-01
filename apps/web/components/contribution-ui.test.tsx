import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ContributionItem } from "@/lib/contribution-ui";
import { ContributionCard } from "./contribution-card";
import { ContributionEmpty, ContributionError, ContributionLoading } from "./contribution-states";
import { ShareAnnotationButton } from "./share-annotation-button";
import { VisibilityBadge } from "./visibility-badge";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string, values?: Record<string, unknown>) => {
      if (namespace === "visibility") {
        if (key === "aria") return `Visibility: ${values?.value}`;
        return key === "personal" ? "Personal" : "Workspace";
      }
      if (namespace === "share") return `share.${key}`;
      return namespace ? `${namespace}.${key}` : key;
    },
  useLocale: () => "en"
}));

vi.mock("./toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Existing component uses the classic JSX runtime; stub it so these tests can
// render the card without changing shared UI code.
vi.mock("./time-stamp", () => ({
  TimeStamp: ({ value }: { value: string }) => React.createElement("time", { dateTime: value }, "timestamp")
}));

function sampleItem(overrides: Partial<ContributionItem> = {}): ContributionItem {
  return {
    id: "ann-1",
    artifactType: "annotation",
    paperId: "paper-1",
    paperTitle: "Primary Paper",
    topicIds: ["topic-root"],
    author: { id: "user-a", name: "Alice" },
    visibility: "PERSONAL",
    createdAt: "2026-01-10T12:00:00.000Z",
    deepLink: "/papers/paper-1?workspaceId=ws-1&artifact=annotation&artifactId=ann-1",
    replyCount: 2,
    ...overrides
  };
}

describe("P3-T07 visibility badge rendering", () => {
  it("distinguishes PERSONAL from WORKSPACE without sensitive information", () => {
    const personal = renderToStaticMarkup(<VisibilityBadge visibility="PERSONAL" />);
    const workspace = renderToStaticMarkup(<VisibilityBadge visibility="WORKSPACE" />);
    expect(personal).toContain('data-visibility="PERSONAL"');
    expect(personal).toContain("Personal");
    expect(personal).toContain('data-testid="visibility-badge"');
    expect(workspace).toContain('data-visibility="WORKSPACE"');
    expect(workspace).toContain("Workspace");
    expect(workspace).not.toContain("Personal");
    for (const html of [personal, workspace]) {
      expect(html).not.toMatch(/@|role=|invitation|snapshot/i);
    }
  });
});

describe("P3-T07 author-only share control", () => {
  const props = {
    workspaceId: "ws-1",
    paperId: "paper-1",
    annotationId: "ann-1",
    visibility: "PERSONAL" as const,
    authorId: "user-a",
    currentUserId: "user-a",
    workspaceActive: true
  };

  it("renders an actionable control only for the author of a PERSONAL annotation", () => {
    const html = renderToStaticMarkup(<ShareAnnotationButton {...props} />);
    expect(html).toContain('data-testid="share-annotation"');
    expect(html).toContain("share.action");
    expect(html).not.toContain("unshare");
  });

  it("never renders a control for a non-author, an already-shared row or an archived workspace", () => {
    expect(renderToStaticMarkup(<ShareAnnotationButton {...props} currentUserId="user-b" />)).toBe("");
    expect(renderToStaticMarkup(<ShareAnnotationButton {...props} visibility="WORKSPACE" />)).toBe("");
    expect(renderToStaticMarkup(<ShareAnnotationButton {...props} workspaceActive={false} />)).toBe("");
  });
});

describe("P3-T07 contribution list rendering", () => {
  const labels = {
    typeAnnotation: "Annotation",
    typeComment: "Comment",
    replies: "2 replies",
    open: "Open"
  };

  it("renders annotation contributions with author, visibility, paper, topic, replies and deep link", () => {
    const html = renderToStaticMarkup(
      <ContributionCard item={sampleItem()} topicNames={{ "topic-root": "Root Topic" }} labels={labels} />
    );
    expect(html).toContain('data-testid="contribution-item"');
    expect(html).toContain('data-artifact-type="annotation"');
    expect(html).toContain("Annotation");
    expect(html).toContain('data-visibility="PERSONAL"');
    expect(html).toContain("Alice");
    expect(html).toContain("Primary Paper");
    expect(html).toContain("Root Topic");
    expect(html).toContain("2 replies");
    expect(html).toContain('href="/papers/paper-1?workspaceId=ws-1&amp;artifact=annotation&amp;artifactId=ann-1"');
  });

  it("renders top-level comment contributions with the WORKSPACE badge", () => {
    const html = renderToStaticMarkup(
      <ContributionCard
        item={sampleItem({ id: "com-1", artifactType: "comment", visibility: "WORKSPACE", replyCount: 0 })}
        topicNames={{}}
        labels={{ ...labels, replies: "No replies" }}
      />
    );
    expect(html).toContain('data-artifact-type="comment"');
    expect(html).toContain("Comment");
    expect(html).toContain('data-visibility="WORKSPACE"');
    expect(html).toContain("No replies");
  });

  it("falls back to ids for missing names without exposing emails", () => {
    const html = renderToStaticMarkup(
      <ContributionCard
        item={sampleItem({ author: { id: "user-x", name: null }, paperTitle: null, topicIds: ["topic-x"] })}
        topicNames={{}}
        labels={labels}
      />
    );
    expect(html).toContain("user-x");
    expect(html).toContain("topic-x");
    expect(html).not.toMatch(/@example|email/i);
  });
});

describe("P3-T07 loading, empty and error states", () => {
  it("renders each state with its accessibility role", () => {
    expect(renderToStaticMarkup(<ContributionLoading label="Loading contributions…" />)).toContain('role="status"');
    expect(renderToStaticMarkup(<ContributionEmpty label="Nothing here" />)).toContain('data-testid="contribution-empty"');
    const error = renderToStaticMarkup(
      <ContributionError label="Failed" retryLabel="Retry" onRetry={() => undefined} />
    );
    expect(error).toContain('role="alert"');
    expect(error).toContain("Retry");
  });
});
