import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace?: string) =>
    (key: string, values?: Record<string, unknown>) => {
      if (namespace === "markdownEditor" && key === "characterCount") {
        return `${values?.count} characters`;
      }
      if (namespace === "markdownEditor" && key === "characterCountWithMax") {
        return `${values?.count} / ${values?.max} characters`;
      }
      return namespace ? `${namespace}.${key}` : key;
    }
}));

vi.mock("./markdown-body", () => ({
  MarkdownBody: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

import { MarkdownEditor } from "./markdown-editor";

describe("P5-T02 MarkdownEditor", () => {
  it("renders Write/Preview tabs, a labelled textarea and preview panel", () => {
    const html = renderToStaticMarkup(
      <MarkdownEditor
        id="body"
        name="body"
        label="Report body"
        value="**Bold**"
        onChange={() => undefined}
        maxLength={100}
      />
    );
    expect(html).toContain('data-testid="markdown-editor"');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('<textarea');
    expect(html).toContain('name="body"');
    expect(html).toContain("Report body");
    expect(html).toContain('data-testid="markdown-preview"');
    expect(html).toContain("**Bold**");
    expect(html).toContain("8 / 100 characters");
  });

  it("shows the empty preview state and plain character count", () => {
    const html = renderToStaticMarkup(
      <MarkdownEditor
        id="detail"
        label="Detail"
        value=""
        onChange={() => undefined}
      />
    );
    expect(html).toContain("markdownEditor.emptyPreview");
    expect(html).toContain("0 characters");
  });
});
