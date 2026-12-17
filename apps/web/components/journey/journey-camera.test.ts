import { describe, expect, it } from "vitest";
import type { AtlasNode } from "./journey-model";
import {
  JOURNEY_CAMERA,
  cameraElevationDegrees,
  computeEstablishingPose,
  computeFocusPose,
  computePathFocusPose,
  computePresetPose,
  easeOutCubic,
  horizontalHalfFov,
  interpolatePose,
  nodeBounds,
  poseFromTarget,
  poseOrientation
} from "./journey-camera";

function node(
  x: number,
  z: number,
  shared = false,
  pathIds: string[] = ["p1"]
): Pick<AtlasNode, "position" | "shared" | "participants"> {
  return {
    position: { x, y: 1, z },
    shared,
    participants: pathIds.map((pathId, index) => ({
      pathId,
      pathName: pathId,
      ownerName: "",
      colorKey: index === 0 ? "teal" : "rose",
      color: index === 0 ? "#42d6c8" : "#f29bb0",
      nodeStatus: "ACTIVE",
      position: index
    }))
  };
}

const base = { position: [0, 72, 92] as const, target: [0, 0, 1] as const };

describe("Journey camera framing", () => {
  it("produces an establishing pose at or above 45 degrees with the fixture nodes in frame", () => {
    const nodes = [node(-40, -20), node(38, -28), node(20, 42), node(-32, 36)];
    const pose = computeEstablishingPose({ base, nodes, aspect: 0.78, compact: false });
    expect(cameraElevationDegrees(pose)).toBeGreaterThanOrEqual(45);
    const bounds = nodeBounds(nodes);
    expect(pose.target[0]).toBeCloseTo(bounds.centerX, 5);
    expect(pose.target[2]).toBeCloseTo(bounds.centerZ, 5);
    const halfWidth = poseOrientation(pose).distance * Math.tan(horizontalHalfFov(0.78));
    expect(halfWidth).toBeGreaterThan(bounds.radius + 4);
  });

  it("pulls back on narrow/mobile canvases while keeping a steep elevation", () => {
    const nodes = [node(-42, -20), node(42, -20), node(0, 44)];
    const desktop = computeEstablishingPose({ base, nodes, aspect: 1.2, compact: false });
    const mobile = computeEstablishingPose({ base, nodes, aspect: 0.62, compact: true });
    expect(poseOrientation(mobile).distance).toBeGreaterThan(poseOrientation(desktop).distance);
    expect(cameraElevationDegrees(mobile)).toBeGreaterThanOrEqual(45);
    expect(cameraElevationDegrees(desktop)).toBeGreaterThanOrEqual(45);
  });

  it("keeps the base pose when there are no nodes but raises it to the contract minimum", () => {
    const pose = computeEstablishingPose({ base, nodes: [], aspect: 1, compact: false });
    expect(cameraElevationDegrees(pose)).toBeGreaterThanOrEqual(45);
    const highBase = { position: [0, 100, 60] as const, target: [0, 0, 0] as const };
    expect(computeEstablishingPose({ base: highBase, nodes: [], aspect: 1, compact: false })).toEqual(
      { position: highBase.position, target: highBase.target }
    );
  });

  it("returns home for the home preset and elevated top/angled presets", () => {
    const home = poseFromTarget([0, 0.4, 0], 150, 50, 0);
    expect(computePresetPose({ home, mode: "home" })).toBe(home);
    const top = computePresetPose({ home, mode: "top" });
    const angled = computePresetPose({ home, mode: "angled" });
    expect(cameraElevationDegrees(top)).toBeCloseTo(JOURNEY_CAMERA.topElevationDegrees, 1);
    expect(cameraElevationDegrees(angled)).toBeCloseTo(JOURNEY_CAMERA.angledElevationDegrees, 1);
    expect(cameraElevationDegrees(angled)).toBeLessThan(cameraElevationDegrees(top));
  });
});

describe("Journey guided approach", () => {
  it("eases position and target with exact endpoints and bounded duration", () => {
    const from = poseFromTarget([0, 0.4, 0], 150, 50, 0);
    const to = poseFromTarget([10, 1.5, -6], 38, 50, 0);
    expect(interpolatePose(from, to, 0)).toEqual(from);
    expect(interpolatePose(from, to, 1)).toEqual(to);
    const mid = interpolatePose(from, to, 0.5);
    expect(mid.position[0]).toBeGreaterThan(from.position[0]);
    expect(mid.position[0]).toBeLessThan(to.position[0]);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(JOURNEY_CAMERA.transitionMs).toBeGreaterThanOrEqual(700);
    expect(JOURNEY_CAMERA.transitionMs).toBeLessThanOrEqual(1100);
  });

  it("focuses a node at a readable distance while keeping current direction", () => {
    const current = poseFromTarget([0, 0.4, 0], 160, 52, 0.4);
    const targetNode = { ...node(12, -8, true, ["p1", "p2"]), position: { x: 12, y: 1.2, z: -8 } };
    const pose = computeFocusPose({ node: targetNode, current, compact: false, homeDistance: 160 });
    expect(pose.target[0]).toBeCloseTo(12, 5);
    expect(pose.target[1]).toBeCloseTo(1.85, 5);
    expect(pose.target[2]).toBeCloseTo(-8, 5);
    const orientation = poseOrientation(pose);
    expect(orientation.distance).toBeLessThan(45);
    expect(orientation.distance).toBeGreaterThan(30);
    expect(orientation.azimuth).toBeCloseTo(0.4, 4);
    expect(orientation.elevationDegrees).toBeGreaterThanOrEqual(34);
    expect(orientation.elevationDegrees).toBeLessThanOrEqual(66);
  });

  it("focuses a researcher path with context margin and falls back to home when empty", () => {
    const nodes = [
      node(-30, -10, true, ["p1", "p2"]),
      node(10, -18, false, ["p1"]),
      node(26, 12, false, ["p1"]),
      node(-14, 30, false, ["p2"])
    ];
    const home = poseFromTarget([0, 0.4, 0], 160, 50, 0);
    const current = poseFromTarget([0, 0.4, 0], 160, 50, 0.2);
    const pose = computePathFocusPose({
      nodes,
      pathId: "p1",
      current,
      home,
      aspect: 0.78,
      compact: false
    });
    expect(pose.target[0]).toBeCloseTo((-30 + 26) / 2, 5);
    expect(pose.target[2]).toBeCloseTo((-18 + 12) / 2, 5);
    expect(poseOrientation(pose).distance).toBeLessThan(poseOrientation(home).distance);
    expect(
      computePathFocusPose({
        nodes,
        pathId: "missing",
        current,
        home,
        aspect: 0.78,
        compact: false
      })
    ).toBe(home);
  });

  it("lands immediately at the target pose under reduced-motion semantics", () => {
    const target = poseFromTarget([4, 1.2, -2], 36, 50, 0);
    // The renderer uses the same destination directly when reduced motion is on.
    expect(interpolatePose(target, target, 1)).toEqual(target);
    expect(cameraElevationDegrees(target)).toBeCloseTo(50, 3);
  });
});
