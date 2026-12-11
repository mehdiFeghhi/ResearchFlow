// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";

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

import { AgentResearchMessage, type AgentMessageView } from "./agent-research-message";

const citation = {
  handle: "E1",
  index: 1,
  paper: { id: "paper-1", title: "Graph Neural Networks for Citation Analysis" },
  document: { id: "doc-1" },
  chunkId: "chunk-1",
  pageNumber: 3,
  endPage: 3,
  sectionPath: "1 Introduction",
  excerpt: "Citation graphs connect papers through references.",
  retrievalMethod: "both"
};

function message(overrides: Partial<AgentMessageView> = {}): AgentMessageView {
  return {
    id: "m1",
    role: "ASSISTANT",
    status: "COMPLETE",
    content: "Citation graphs connect papers [E1].",
    citations: [citation],
    contentJson: {
      structured: {
        findings: [{ text: "Citation graphs connect papers.", evidence: ["E1"] }],
        limitations: ["Small sample"],
        confidence: "medium",
        nextSteps: ["Read the full section"]
      },
      citations: [citation],
      citationValidation: { citedHandles: ["E1"], rejectedHandles: [] },
      evidenceSufficiency: "limited"
    },
    seq: 1,
    createdAt: new Date().toISOString(),
    runId: "run-1",
    ...overrides
  };
}

afterEach(() => cleanup());

describe("AgentResearchMessage", () => {
  it("renders inline citations as canonical paper links with the page", () => {
    render(<AgentResearchMessage message={message()} />);
    const inline = screen.getByTestId("agent-inline-citation");
    expect(inline.getAttribute("href")).toBe("/papers/paper-1?from=agent&page=3");
    const source = screen.getByTestId("agent-source-link");
    expect(source.getAttribute("href")).toBe("/papers/paper-1?from=agent&page=3");
    expect(screen.getByText("Graph Neural Networks for Citation Analysis")).toBeTruthy();
  });

  it("renders structured findings, limitations, confidence and sufficiency", () => {
    render(<AgentResearchMessage message={message()} />);
    expect(screen.getByText("Key findings")).toBeTruthy();
    expect(screen.getByText("Citation graphs connect papers.")).toBeTruthy();
    expect(screen.getByText("Small sample")).toBeTruthy();
    expect(screen.getByText(/Medium/)).toBeTruthy();
    expect(screen.getByTestId("agent-evidence-status").textContent).toContain("Limited evidence");
  });

  it("never turns an unknown handle into a citation", () => {
    render(
      <AgentResearchMessage
        message={message({ content: "A claim [E9].", citations: [citation] })}
      />
    );
    expect(screen.queryByTestId("agent-inline-citation")).toBeNull();
    expect(screen.getByText(/A claim/)).toBeTruthy();
    expect(screen.getByText("[E9]")).toBeTruthy();
  });

  it("shows a citation-validation warning and partial status", () => {
    render(
      <AgentResearchMessage
        message={message({
          status: "PARTIAL",
          contentJson: {
            citations: [citation],
            citationValidation: { rejectedHandles: ["E7"] },
            evidenceSufficiency: "limited"
          }
        })}
      />
    );
    expect(screen.getByTestId("agent-citation-warning").textContent).toContain("1 citation");
    expect(screen.getByText("Partial answer")).toBeTruthy();
  });

  it("renders an explicit no-sources state", () => {
    render(
      <AgentResearchMessage
        message={message({
          content: "No relevant evidence was found.",
          citations: [],
          contentJson: { citations: [], evidenceSufficiency: "none" }
        })}
      />
    );
    expect(screen.getByTestId("agent-no-sources")).toBeTruthy();
    expect(screen.getByTestId("agent-evidence-status").textContent).toContain("No evidence cited");
  });
});
