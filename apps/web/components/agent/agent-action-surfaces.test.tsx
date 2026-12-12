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
    useLocale: () => "en",
    useTranslations:
      (namespace?: string) =>
      (key: string): string =>
        en[namespace ?? ""]?.[key] ?? key
  };
});

import { AgentApprovalPanel, type AgentApprovalItem } from "./agent-approval-panel";
import { AgentArtifactsPanel } from "./agent-artifacts-panel";

const approval: AgentApprovalItem = {
  id: "approval-1",
  status: "PENDING",
  tool: "research.propose_report_publication",
  target: { type: "report", id: "report-1", label: "Literature review" },
  consequences: ["Publishes the DRAFT report to the Workspace record."],
  args: { reportId: "report-1" },
  payloadHash: "a".repeat(64),
  runId: "run-1",
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  decidedAt: null,
  artifact: null
};

describe("Agent action surfaces", () => {
  afterEach(cleanup);

  it("shows the exact payload, target, consequences and expiry for approval", () => {
    render(
      <AgentApprovalPanel workspaceId="ws-1" approvals={[approval]} onDecided={() => undefined} />
    );
    expect(screen.getByText(/Literature review/)).toBeTruthy();
    expect(screen.getByText(/research\.propose_report_publication/)).toBeTruthy();
    expect(screen.getByText(/reportId/)).toBeTruthy();
    expect(screen.getByText(/Publishes the DRAFT report/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
  });

  it("links created artifacts to canonical pages and reports failures", () => {
    render(
      <AgentArtifactsPanel
        artifacts={[
          {
            id: "a1",
            runId: "run-1",
            kind: "research_report",
            status: "EXECUTED",
            canonicalType: "reading_report",
            canonicalId: "report-1",
            errorCode: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            link: "/reports?workspaceId=ws-1"
          },
          {
            id: "a2",
            runId: "run-1",
            kind: "research_task",
            status: "FAILED",
            canonicalType: "research_task",
            canonicalId: "task-1",
            errorCode: "FORBIDDEN",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            link: null
          }
        ]}
      />
    );
    expect(screen.getByText("Research report")).toBeTruthy();
    expect(screen.getByText("Research task")).toBeTruthy();
    expect(screen.getByText("FORBIDDEN")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/reports?workspaceId=ws-1");
  });

  it("renders an empty approval state without prompting for reads", () => {
    render(<AgentApprovalPanel workspaceId="ws-1" approvals={[]} onDecided={() => undefined} />);
    expect(screen.getByText("No action is waiting for approval.")).toBeTruthy();
  });
});
