import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string, values?: Record<string, unknown>) => {
      if (namespace === "discussion" && key === "characterCountWithMax") {
        return `${values?.count} / ${values?.max} characters`;
      }
      return namespace ? `${namespace}.${key}` : key;
    }
}));

vi.mock("./markdown-body", () => ({
  MarkdownBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

import { DiscussionThread } from "./discussion-thread";

function render(workspaceActive = true) {
  return renderToStaticMarkup(
    <DiscussionThread
      workspaceId="ws-1"
      anchorType="REPORT"
      anchorId="report-1"
      currentUserId="user-a"
      role="member"
      parentVisibility="WORKSPACE"
      parentAuthorId="user-b"
      workspaceActive={workspaceActive}
    />
  );
}

describe("P5-T03 DiscussionThread", () => {
  it("renders a labelled thread, loading state and composer for a member", () => {
    const html = render();
    expect(html).toContain('data-testid="discussion-thread"');
    expect(html).toContain("discussion.title");
    expect(html).toContain("discussion.loading");
    expect(html).toContain('data-testid="discussion-create"');
    expect(html).toContain("0 / 20000 characters");
  });

  it("hides the composer in an archived workspace", () => {
    const html = render(false);
    expect(html).not.toContain('data-testid="discussion-create"');
  });
});
