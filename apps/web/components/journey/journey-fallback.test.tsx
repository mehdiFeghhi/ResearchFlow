// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AtlasEdge, AtlasNode } from "./journey-model";
import { PATH_THREAD_DASHES } from "./journey-model";
import { JourneyFallback } from "./journey-fallback";
import { ThemeProvider } from "@/components/theme/theme-provider";

function makeNode(overrides: Partial<AtlasNode> & Pick<AtlasNode, "key" | "entityType" | "entityId">): AtlasNode {
  return {
    title: `Resource ${overrides.entityId}`,
    subtitle: null,
    href: `/resource/${overrides.entityId}`,
    status: "ACTIVE",
    targetArchived: false,
    participants: [
      {
        pathId: "p1",
        pathName: "Ava",
        ownerName: "",
        colorKey: "teal",
        color: "#42d6c8",
        nodeStatus: "ACTIVE",
        position: 0
      }
    ],
    shared: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    position: { x: 10, y: 1, z: 4 },
    manualPosition: false,
    layoutVersion: null,
    positionUpdatedBy: null,
    ...overrides
  };
}

const sharedNode = makeNode({
  key: "PAPER:p1",
  entityType: "PAPER",
  entityId: "p1",
  title: "Shared canonical paper",
  shared: true,
  status: "ACTIVE",
  position: { x: -8, y: 1.2, z: -4 },
  participants: [
    {
      pathId: "p1",
      pathName: "Ava",
      ownerName: "",
      colorKey: "teal",
      color: "#42d6c8",
      nodeStatus: "ACTIVE",
      position: 0
    },
    {
      pathId: "p2",
      pathName: "Lina",
      ownerName: "Dr. Lina",
      colorKey: "rose",
      color: "#f29bb0",
      nodeStatus: "COMPLETED",
      position: 1
    }
  ]
});

const exclusiveNode = makeNode({
  key: "REPORT:r1",
  entityType: "REPORT",
  entityId: "r1",
  title: "Exclusive report",
  status: "COMPLETED",
  position: { x: 14, y: 0.9, z: 10 }
});

const edge: AtlasEdge = {
  id: "p1:PAPER:p1->REPORT:r1",
  pathId: "p1",
  pathName: "Ava",
  ownerName: "",
  color: "#42d6c8",
  colorKey: "teal",
  fromKey: "PAPER:p1",
  toKey: "REPORT:r1",
  fromPosition: sharedNode.position,
  toPosition: exclusiveNode.position,
  fromIndex: 0,
  toIndex: 1
};

const regionLabels = {
  TOPIC: "Topic",
  PAPER: "Paper",
  FINDING: "Finding",
  REPORT: "Report",
  TASK: "Task",
  WEBSITE: "Website"
};

afterEach(() => cleanup());

describe("JourneyFallback", () => {
  it("renders one canonical node per resource, path ownership dashes and the localized notice", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <JourneyFallback
        ariaLabel="Flat carpet map"
        edges={[edge]}
        fallback="3D rendering is unavailable on this device."
        fallbackHint="Select a resource in the flat carpet map."
        fallbackTitle="Woven overview"
        nodes={[sharedNode, exclusiveNode]}
        onSelect={onSelect}
        regionLabels={regionLabels}
        selectedKey={null}
        statusLabels={{ ACTIVE: "Active", COMPLETED: "Completed" }}
      />
    );

    expect(screen.getByTestId("journey-fallback")).toBeTruthy();
    expect(screen.getByText("Woven overview")).toBeTruthy();
    expect(screen.getByText("3D rendering is unavailable on this device.")).toBeTruthy();
    expect(screen.getByText("Select a resource in the flat carpet map.")).toBeTruthy();

    const nodes = container.querySelectorAll("[data-node-key]");
    expect(nodes).toHaveLength(2);
    expect(container.querySelectorAll('[data-node-key="PAPER:p1"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-node-key="REPORT:r1"]')).toHaveLength(1);

    const thread = container.querySelector("path[stroke-dasharray]");
    expect(thread?.getAttribute("stroke-dasharray")).toBe(PATH_THREAD_DASHES.teal);
    expect(thread?.getAttribute("stroke")).toBe("#42d6c8");

    const shared = container.querySelector('[data-node-key="PAPER:p1"]');
    expect(shared?.getAttribute("aria-label")).toContain("Paper: Shared canonical paper — Active");
    expect(shared?.querySelectorAll("circle").length).toBeGreaterThanOrEqual(4);
    expect(shared?.innerHTML).toContain("#42d6c8");
    expect(shared?.innerHTML).toContain("#f29bb0");
  });


  it("responds to Light theme with the daylit fallback palette while preserving semantics", () => {
    const { container } = render(
      <ThemeProvider initialPreference="light" initialResolvedTheme="light">
        <JourneyFallback
          ariaLabel="Flat carpet map"
          edges={[edge]}
          fallback="3D rendering is unavailable on this device."
          nodes={[sharedNode, exclusiveNode]}
          onSelect={vi.fn()}
          regionLabels={regionLabels}
          selectedKey="PAPER:p1"
          statusLabels={{ ACTIVE: "Active", COMPLETED: "Completed" }}
        />
      </ThemeProvider>
    );
    const stops = [...container.querySelectorAll("stop")].map((stop) =>
      stop.getAttribute("stop-color")
    );
    expect(stops).toContain("#f8f2e4");
    expect(stops).toContain("#e3d5b9");
    const thread = container.querySelector("path[stroke-dasharray]");
    expect(thread?.getAttribute("stroke")).toBe("#0d7a70");
    expect(thread?.getAttribute("stroke-dasharray")).toBe(PATH_THREAD_DASHES.teal);
    expect(container.querySelectorAll("[data-node-key]")).toHaveLength(2);
  });

  it("supports pointer and keyboard selection without duplicating shared resources", () => {
    const onSelect = vi.fn();
    const { container } = render(
      <JourneyFallback
        ariaLabel="Flat carpet map"
        edges={[edge]}
        fallback="3D rendering is unavailable on this device."
        nodes={[sharedNode, exclusiveNode]}
        onSelect={onSelect}
        regionLabels={regionLabels}
        selectedKey="PAPER:p1"
        statusLabels={{ ACTIVE: "Active", COMPLETED: "Completed" }}
      />
    );
    const shared = container.querySelector('[data-node-key="PAPER:p1"]') as HTMLElement;
    fireEvent.click(shared);
    expect(onSelect).toHaveBeenCalledWith("PAPER:p1");

    const report = container.querySelector('[data-node-key="REPORT:r1"]') as HTMLElement;
    fireEvent.keyDown(report, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("REPORT:r1");
    expect(
      screen.getAllByRole("button", { name: /Shared canonical paper/ }).length
    ).toBeGreaterThanOrEqual(1);
  });
});
