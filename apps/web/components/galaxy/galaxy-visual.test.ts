import { describe, expect, it } from "vitest";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import type { GalaxyPosition } from "@/lib/galaxy/model";
import {
  GALAXY_CAMERA,
  computeFocusCamera,
  computeOverviewCamera,
  computeRestoreCamera,
  computeZoomCamera,
  fitFactorForAspect
} from "./galaxy-camera";
import {
  DOCUMENT_GEOMETRY,
  documentEmphasisScale,
  documentOpenTarget,
  documentOrientationSeed,
  documentScale,
  edgeAttachmentOffset,
  labelLayoutForTitle,
  placeLabelRects,
  rankLabelCandidates,
  relationshipDash,
  truncateLabelTitle,
  wrapTitleLines
} from "./galaxy-paper";

function paper(id: string, overrides: Partial<GalaxyPaperDto> = {}): GalaxyPaperDto {
  return {
    id,
    title: `Paper ${id}`,
    authors: ["Ada Lovelace"],
    year: 2024,
    venue: "NeurIPS",
    citationCount: 10,
    citationCountSource: "openalex",
    abstract: null,
    doi: null,
    arxivId: null,
    source: "openalex",
    externalUrl: null,
    pdfUrl: null,
    inLibrary: true,
    providers: ["openalex"],
    identities: [],
    topics: [],
    ...overrides
  };
}

function edge(
  id: string,
  sourcePaperId: string,
  targetPaperId: string,
  type: GalaxyEdgeDto["type"] = "CITES"
): GalaxyEdgeDto {
  return {
    id,
    sourcePaperId,
    targetPaperId,
    type,
    score: null,
    sourceProvider: "openalex",
    derivationMethod: "fixture",
    evidence: {},
    lastUpdatedAt: "2026-01-01T00:00:00.000Z"
  };
}

describe("galaxy document visual model", () => {
  it("derives a deterministic document scale with focal > neighbours > deep papers", () => {
    const focal = documentScale(paper("focal", { citationCount: 0 }), true, 0);
    const neighbour = documentScale(paper("n", { citationCount: 20 }), false, 4);
    const deep = documentScale(paper("d", { citationCount: 0 }), false, 1);
    const cited = documentScale(paper("c", { citationCount: 100000 }), false, 1);
    expect(focal).toBe(DOCUMENT_GEOMETRY.focalScale);
    expect(focal).toBeGreaterThan(neighbour);
    expect(neighbour).toBeGreaterThanOrEqual(deep);
    expect(cited).toBeGreaterThanOrEqual(deep);
    expect(deep).toBeGreaterThanOrEqual(DOCUMENT_GEOMETRY.minScale);
    expect(cited).toBeLessThanOrEqual(DOCUMENT_GEOMETRY.maxScale);
    expect(documentScale(paper("n"), false, 2)).toBe(documentScale(paper("n"), false, 2));
  });

  it("computes open and emphasis state without mutating canonical layout", () => {
    expect(documentOpenTarget({ isFocal: true, isSelected: false, isHovered: false })).toBe(1);
    expect(documentOpenTarget({ isFocal: false, isSelected: true, isHovered: false })).toBe(1);
    expect(documentOpenTarget({ isFocal: false, isSelected: false, isHovered: true })).toBe(0.55);
    expect(documentOpenTarget({ isFocal: false, isSelected: false, isHovered: false })).toBe(0);

    const base = 0.5;
    expect(
      documentEmphasisScale({ baseScale: base, isFocal: true, isSelected: true, isHovered: true })
    ).toBe(base);
    expect(
      documentEmphasisScale({ baseScale: base, isFocal: false, isSelected: true, isHovered: false })
    ).toBeGreaterThan(base);
    expect(
      documentEmphasisScale({ baseScale: base, isFocal: false, isSelected: false, isHovered: true })
    ).toBeGreaterThan(base);
    expect(
      documentEmphasisScale({ baseScale: base, isFocal: false, isSelected: false, isHovered: false })
    ).toBe(base);
  });

  it("keeps deterministic bounded folio orientation and edge attachment offsets", () => {
    const first = documentOrientationSeed("paper-a");
    const second = documentOrientationSeed("paper-a");
    expect(first).toEqual(second);
    expect(Math.abs(first.yawOffset)).toBeLessThanOrEqual(0.17);
    expect(Math.abs(first.pitch)).toBeLessThanOrEqual(0.07);
    expect(Math.abs(first.roll)).toBeLessThanOrEqual(0.06);
    expect(edgeAttachmentOffset(0.1)).toBeGreaterThanOrEqual(0.28);
    expect(edgeAttachmentOffset(5)).toBeLessThanOrEqual(0.95);
    expect(edgeAttachmentOffset(0.5)).toBeGreaterThan(edgeAttachmentOffset(0.3));
  });

  it("wraps complete scholarly titles into one-to-three-line label plates", () => {
    const short = labelLayoutForTitle("Short Paper");
    expect(short.lines).toEqual(["Short Paper"]);
    expect(short.aspect).toBeLessThan(0.2);
    const twoLine = labelLayoutForTitle(
      "Classical Scholarly Documents in Deep Space: A Visual Grammar for Scientific Discovery"
    );
    expect(twoLine.lines.length).toBe(2);
    expect(twoLine.lines.join(" ")).toBe(
      "Classical Scholarly Documents in Deep Space: A Visual Grammar for Scientific Discovery"
    );
    expect(twoLine.aspect).toBeGreaterThan(short.aspect);
    const threeLine = labelLayoutForTitle(
      "A deliberately very long classical scholarly paper title that needs three lines to remain complete in the atlas"
    );
    expect(threeLine.lines.length).toBeLessThanOrEqual(3);
    expect(threeLine.aspect).toBeGreaterThan(twoLine.aspect);
  });

  it("maps relationship dash patterns with non-zero dash and gap values", () => {
    expect(relationshipDash([])).toEqual({ dashed: false, dashSize: 0, gapSize: 0 });
    const dashed = relationshipDash([2, 4]);
    expect(dashed.dashed).toBe(true);
    expect(dashed.dashSize).toBeGreaterThan(0);
    expect(dashed.gapSize).toBeGreaterThan(dashed.dashSize);
    const tiny = relationshipDash([0, 0]);
    expect(tiny.dashSize).toBeGreaterThanOrEqual(0.08);
    expect(tiny.gapSize).toBeGreaterThanOrEqual(0.12);
  });
});

describe("galaxy camera framing", () => {
  it("uses an aspect-aware bounded fit factor", () => {
    expect(fitFactorForAspect(1.5)).toBe(1);
    expect(fitFactorForAspect(0.85)).toBe(1);
    const narrow = fitFactorForAspect(0.53);
    const narrower = fitFactorForAspect(0.35);
    expect(narrow).toBeGreaterThan(1);
    expect(narrower).toBeGreaterThanOrEqual(narrow);
    expect(narrower).toBeLessThanOrEqual(1.9);
  });

  it("frames the overview at the origin and pulls back on mobile", () => {
    const desktop = computeOverviewCamera(1440 / 900);
    const mobile = computeOverviewCamera(390 / 844);
    expect(desktop.target).toEqual([0, 0, 0]);
    expect(desktop.position[1]).toBeGreaterThan(0);
    expect(desktop.position[2]).toBeGreaterThan(0);
    const desktopDistance = Math.hypot(...desktop.position);
    expect(desktopDistance).toBeCloseTo(GALAXY_CAMERA.overviewDistance, 5);
    const mobileDistance = Math.hypot(...mobile.position);
    expect(mobileDistance).toBeGreaterThan(desktopDistance);
    expect(computeOverviewCamera(1440 / 900)).toEqual(desktop);
  });

  it("approaches a selected paper along the current viewing direction with bounded distance", () => {
    const framing = computeFocusCamera({
      target: [2, 0.5, -1],
      currentPosition: [0, 7.2, 18],
      currentTarget: [0, 0, 0],
      fitFactor: 1
    });
    expect(framing.target).toEqual([2, 0.5, -1]);
    const offset: [number, number, number] = [
      framing.position[0] - 2,
      framing.position[1] - 0.5,
      framing.position[2] + 1
    ];
    const offsetLength = Math.hypot(offset[0], offset[1], offset[2]);
    expect(offsetLength).toBeCloseTo(GALAXY_CAMERA.focusDistance, 5);
    const original = [0, 7.2, 18] as const;
    const originalLength = Math.hypot(original[0], original[1], original[2]);
    expect(offset[0] / offsetLength).toBeCloseTo(original[0] / originalLength, 5);
    expect(offset[1] / offsetLength).toBeCloseTo(original[1] / originalLength, 5);
    expect(offset[2] / offsetLength).toBeCloseTo(original[2] / originalLength, 5);

    const mobile = computeFocusCamera({
      target: [0, 0, 0],
      currentPosition: [0, 7.2, 18],
      currentTarget: [0, 0, 0],
      fitFactor: 1.6
    });
    expect(Math.hypot(...mobile.position)).toBeGreaterThan(GALAXY_CAMERA.focusDistance);

    const degenerate = computeFocusCamera({
      target: [1, 1, 1],
      currentPosition: [1, 1, 1],
      currentTarget: [1, 1, 1],
      fitFactor: 1
    });
    expect(Math.hypot(
      degenerate.position[0] - 1,
      degenerate.position[1] - 1,
      degenerate.position[2] - 1
    )).toBeCloseTo(GALAXY_CAMERA.focusDistance, 5);
  });

  it("zooms and restores within orbit bounds", () => {
    const closer = computeZoomCamera({
      currentPosition: [0, 4, 12],
      currentTarget: [0, 0, 0],
      factor: 0.5
    });
    expect(Math.hypot(...closer.position)).toBeCloseTo(Math.hypot(0, 4, 12) * 0.5, 5);
    const tooClose = computeZoomCamera({
      currentPosition: [0, 0, 5],
      currentTarget: [0, 0, 0],
      factor: 0.001
    });
    expect(Math.hypot(...tooClose.position)).toBeCloseTo(GALAXY_CAMERA.minDistance, 5);
    const tooFar = computeZoomCamera({
      currentPosition: [0, 0, 5],
      currentTarget: [0, 0, 0],
      factor: 1000
    });
    expect(Math.hypot(...tooFar.position)).toBeCloseTo(GALAXY_CAMERA.maxDistance, 5);
    const invalid = computeZoomCamera({
      currentPosition: [0, 0, 5],
      currentTarget: [0, 0, 0],
      factor: Number.NaN
    });
    expect(Math.hypot(...invalid.position)).toBeCloseTo(5, 5);

    const restored = computeRestoreCamera({
      position: [0, 0, 100],
      target: [0, 0, 0]
    });
    expect(Math.hypot(...restored.position)).toBeCloseTo(GALAXY_CAMERA.maxDistance, 5);
    expect(restored.target).toEqual([0, 0, 0]);
  });
});

describe("galaxy label prioritization", () => {
  const nodes = [
    paper("focal"),
    paper("selected"),
    paper("hovered"),
    paper("neighbor-a"),
    paper("neighbor-b"),
    paper("deep")
  ];
  const positions = new Map<string, GalaxyPosition>([
    ["focal", { x: 0, y: 0, z: 0 }],
    ["selected", { x: 4, y: 0, z: 1 }],
    ["hovered", { x: -4, y: 0, z: 1 }],
    ["neighbor-a", { x: 0, y: 0, z: 5 }],
    ["neighbor-b", { x: 0, y: 0, z: -5 }],
    ["deep", { x: 8, y: 0, z: 8 }]
  ]);
  const edges = [
    edge("e1", "focal", "neighbor-a"),
    edge("e2", "focal", "neighbor-b"),
    edge("e3", "neighbor-a", "deep")
  ];

  it("always ranks selected, hovered and focal labels first, then direct neighbours", () => {
    const ranked = rankLabelCandidates({
      nodes,
      positions,
      edges,
      focalId: "focal",
      selectedId: "selected",
      hoveredId: "hovered",
      cameraPosition: [0, 7, 18],
      limit: 6
    });
    expect(ranked.slice(0, 3)).toEqual(["selected", "hovered", "focal"]);
    expect(ranked.slice(3, 5).sort()).toEqual(["neighbor-a", "neighbor-b"]);
    expect(ranked[5]).toBe("deep");
  });

  it("respects limits, skips missing positions and is deterministic", () => {
    const input = {
      nodes: [...nodes, paper("no-position")],
      positions,
      edges,
      focalId: "focal",
      selectedId: null,
      hoveredId: null,
      cameraPosition: [0, 7, 18] as const,
      limit: 2
    };
    const first = rankLabelCandidates(input);
    expect(first).toHaveLength(2);
    expect(first[0]).toBe("focal");
    expect(first).not.toContain("no-position");
    expect(rankLabelCandidates(input)).toEqual(first);
    expect(rankLabelCandidates({ ...input, limit: 0 })).toEqual([]);
  });

  it("suppresses overlapping lower-priority labels while keeping non-overlapping ones", () => {
    const placed = placeLabelRects(
      [
        { id: "focal", x: 0, y: 0, width: 100, height: 30 },
        { id: "overlap", x: 20, y: 10, width: 100, height: 30 },
        { id: "clear", x: 140, y: 0, width: 100, height: 30 },
        { id: "invalid", x: Number.NaN, y: 0, width: 10, height: 10 }
      ],
      6
    );
    expect(placed).toEqual(["focal", "clear"]);
  });

  it("truncates and wraps labels without losing whitespace normalization", () => {
    expect(truncateLabelTitle("  A   short title  ")).toBe("A short title");
    const long = "A very long classical scholarly paper title that exceeds the label budget";
    const truncated = truncateLabelTitle(long, 20);
    expect(truncated.length).toBeLessThanOrEqual(20);
    expect(truncated.endsWith("…")).toBe(true);
    const lines = wrapTitleLines(long, 24, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.every((line) => line.length <= 25)).toBe(true);
    expect(wrapTitleLines("Short", 24, 3)).toEqual(["Short"]);
  });
});
