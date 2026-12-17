import type { AtlasNode } from "./journey-model";

/**
 * Deterministic Research Journey camera math.
 *
 * The establishing view is an elevated top-down/isometric framing of the woven
 * carpet. Guided approaches and presets ease over a bounded 700–1100 ms window;
 * reduced motion applies the destination pose immediately. Keeping the math
 * pure lets the Three.js scene and unit tests share one source of truth.
 */

export type Vec3 = readonly [number, number, number];

export type CameraPose = {
  readonly position: Vec3;
  readonly target: Vec3;
};

export const JOURNEY_CAMERA = {
  fov: 48,
  establishingElevationDegrees: 50,
  compactElevationDegrees: 54,
  minEstablishingElevationDegrees: 45,
  topElevationDegrees: 82,
  angledElevationDegrees: 42,
  transitionMs: 900,
  minTransitionMs: 700,
  maxTransitionMs: 1100,
  minDistance: 96,
  maxDistance: 350,
  focusDistanceDesktop: 38,
  focusDistanceCompact: 46
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function degToRad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function radToDeg(radians: number): number {
  return (radians * 180) / Math.PI;
}

/** Camera elevation above the horizon in degrees for a pose. */
export function cameraElevationDegrees(pose: CameraPose): number {
  const dx = pose.position[0] - pose.target[0];
  const dy = pose.position[1] - pose.target[1];
  const dz = pose.position[2] - pose.target[2];
  return radToDeg(Math.atan2(dy, Math.hypot(dx, dz)));
}

/** Horizontal half field of view in radians for a vertical FOV and aspect. */
export function horizontalHalfFov(aspect: number, fovDegrees: number = JOURNEY_CAMERA.fov): number {
  const safeAspect = Math.max(0.35, aspect);
  return Math.atan(Math.tan(degToRad(fovDegrees / 2)) * safeAspect);
}

/** Offset from a target for a distance, elevation and azimuth (0 = +Z). */
export function offsetFromPose(
  distance: number,
  elevationDegrees: number,
  azimuthRadians = 0
): Vec3 {
  const elevation = degToRad(elevationDegrees);
  const horizontal = Math.cos(elevation) * distance;
  return [
    Math.sin(azimuthRadians) * horizontal,
    Math.sin(elevation) * distance,
    Math.cos(azimuthRadians) * horizontal
  ];
}

export function poseFromTarget(
  target: Vec3,
  distance: number,
  elevationDegrees: number,
  azimuthRadians = 0
): CameraPose {
  const offset = offsetFromPose(distance, elevationDegrees, azimuthRadians);
  return {
    target,
    position: [target[0] + offset[0], target[1] + offset[1], target[2] + offset[2]]
  };
}

/** Current horizontal azimuth and elevation of a camera pose. */
export function poseOrientation(pose: CameraPose): {
  azimuth: number;
  elevationDegrees: number;
  distance: number;
} {
  const dx = pose.position[0] - pose.target[0];
  const dy = pose.position[1] - pose.target[1];
  const dz = pose.position[2] - pose.target[2];
  const horizontal = Math.hypot(dx, dz);
  return {
    azimuth: Math.atan2(dx, dz),
    elevationDegrees: radToDeg(Math.atan2(dy, horizontal)),
    distance: Math.hypot(horizontal, dy)
  };
}

export function easeOutCubic(t: number): number {
  const clamped = clamp(t, 0, 1);
  return 1 - Math.pow(1 - clamped, 3);
}

/** Interpolate position and target; endpoints are exact at t=0 and t=1. */
export function interpolatePose(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const progress = easeOutCubic(t);
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  return {
    position: [
      from.position[0] + (to.position[0] - from.position[0]) * progress,
      from.position[1] + (to.position[1] - from.position[1]) * progress,
      from.position[2] + (to.position[2] - from.position[2]) * progress
    ],
    target: [
      from.target[0] + (to.target[0] - from.target[0]) * progress,
      from.target[1] + (to.target[1] - from.target[1]) * progress,
      from.target[2] + (to.target[2] - from.target[2]) * progress
    ]
  };
}

export function nodeBounds(nodes: readonly Pick<AtlasNode, "position">[]): {
  centerX: number;
  centerZ: number;
  radius: number;
} {
  if (nodes.length === 0) return { centerX: 0, centerZ: 0, radius: 0 };
  let minX = 0;
  let maxX = 0;
  let minZ = 0;
  let maxZ = 0;
  for (const node of nodes) {
    minX = Math.min(minX, node.position.x);
    maxX = Math.max(maxX, node.position.x);
    minZ = Math.min(minZ, node.position.z);
    maxZ = Math.max(maxZ, node.position.z);
  }
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  let radius = 0;
  for (const node of nodes) {
    radius = Math.max(
      radius,
      Math.hypot(node.position.x - centerX, node.position.z - centerZ)
    );
  }
  return { centerX, centerZ, radius };
}

/**
 * Establishing overview: elevated ≥45°, centered on the active carpet field and
 * fitted to the canonical nodes plus the inner medallion/border composition.
 */
export function computeEstablishingPose(input: {
  readonly base: { position: Vec3; target: Vec3 };
  readonly nodes: readonly Pick<AtlasNode, "position">[];
  readonly aspect: number;
  readonly compact: boolean;
}): CameraPose {
  if (input.nodes.length === 0) {
    const basePose: CameraPose = {
      position: input.base.position,
      target: input.base.target
    };
    const currentElevation = cameraElevationDegrees(basePose);
    if (currentElevation >= JOURNEY_CAMERA.minEstablishingElevationDegrees) return basePose;
    const { azimuth, distance } = poseOrientation(basePose);
    return poseFromTarget(
      input.base.target,
      distance,
      JOURNEY_CAMERA.establishingElevationDegrees,
      azimuth
    );
  }
  const bounds = nodeBounds(input.nodes);
  const framingRadius = Math.max(
    bounds.radius + (input.compact ? 4 : 9),
    input.compact ? 34 : 58
  );
  const halfFov = horizontalHalfFov(input.aspect);
  const fittedDistance = (framingRadius / Math.max(Math.tan(halfFov), 0.08)) * 1.04;
  const distance = clamp(
    Math.max(fittedDistance, 108),
    JOURNEY_CAMERA.minDistance,
    JOURNEY_CAMERA.maxDistance
  );
  const elevation = input.compact
    ? JOURNEY_CAMERA.compactElevationDegrees
    : JOURNEY_CAMERA.establishingElevationDegrees;
  return poseFromTarget(
    [bounds.centerX, input.base.target[1] ?? 0, bounds.centerZ],
    distance,
    elevation,
    0
  );
}

/** Top-down / angled / home presets. */
export function computePresetPose(input: {
  readonly home: CameraPose;
  readonly mode: "home" | "top" | "angled";
  readonly compact?: boolean;
}): CameraPose {
  if (input.mode === "home") return input.home;
  const { target } = input.home;
  const orientation = poseOrientation(input.home);
  if (input.mode === "top") {
    return poseFromTarget(
      target,
      clamp(orientation.distance * 0.92, JOURNEY_CAMERA.minDistance, JOURNEY_CAMERA.maxDistance),
      JOURNEY_CAMERA.topElevationDegrees,
      0
    );
  }
  return poseFromTarget(
    target,
    clamp(orientation.distance * 0.84, JOURNEY_CAMERA.minDistance, JOURNEY_CAMERA.maxDistance),
    input.compact ? 38 : JOURNEY_CAMERA.angledElevationDegrees,
    0
  );
}

/**
 * Focused node approach: keep the current viewing direction (spatially
 * continuous), clamp the elevation to a readable band, and pull to a distance
 * that keeps surrounding paths in frame.
 */
export function computeFocusPose(input: {
  readonly node: Pick<AtlasNode, "position" | "shared">;
  readonly current: CameraPose;
  readonly compact: boolean;
  readonly homeDistance?: number;
}): CameraPose {
  // On compact viewports the details sheet occupies the lower part of the
  // stage, so bias the look target toward the camera to keep the selected
  // node and its detached label in the upper visible band.
  const compactBias = input.compact ? 4.2 : 0;
  const target: Vec3 = [
    input.node.position.x,
    input.node.position.y + 0.65,
    input.node.position.z + compactBias
  ];
  const currentOrientation = poseOrientation(input.current);
  let elevation = clamp(currentOrientation.elevationDegrees, 34, 66);
  if (!Number.isFinite(elevation)) elevation = JOURNEY_CAMERA.establishingElevationDegrees;
  const azimuth = Number.isFinite(currentOrientation.azimuth)
    ? currentOrientation.azimuth
    : 0;
  const baseDistance = input.compact
    ? JOURNEY_CAMERA.focusDistanceCompact
    : input.node.shared
      ? JOURNEY_CAMERA.focusDistanceDesktop - 4
      : JOURNEY_CAMERA.focusDistanceDesktop;
  const homeDistance = input.homeDistance ?? JOURNEY_CAMERA.maxDistance;
  const distance = clamp(baseDistance, 24, Math.max(24, homeDistance * 0.72));
  return poseFromTarget(target, distance, elevation, azimuth);
}

/**
 * Researcher-path focus: frame the path's participating nodes with context
 * margin so surrounding paths remain visible. Falls back to home for an empty
 * path.
 */
export function computePathFocusPose(input: {
  readonly nodes: readonly Pick<AtlasNode, "position" | "participants">[];
  readonly pathId: string;
  readonly current: CameraPose;
  readonly home: CameraPose;
  readonly aspect: number;
  readonly compact: boolean;
}): CameraPose {
  const pathNodes = input.nodes.filter((node) =>
    node.participants.some((participant) => participant.pathId === input.pathId)
  );
  if (pathNodes.length === 0) return input.home;
  const bounds = nodeBounds(pathNodes);
  const halfFov = horizontalHalfFov(input.aspect);
  const homeDistance = poseOrientation(input.home).distance;
  const distance = clamp(
    (Math.max(bounds.radius + 8, 20) * 0.9) / Math.max(Math.tan(halfFov), 0.08),
    64,
    homeDistance * 0.78
  );
  const orientation = poseOrientation(input.current);
  const elevation = clamp(
    Number.isFinite(orientation.elevationDegrees)
      ? orientation.elevationDegrees
      : JOURNEY_CAMERA.establishingElevationDegrees,
    40,
    58
  );
  const azimuth = Number.isFinite(orientation.azimuth) ? orientation.azimuth : 0;
  return poseFromTarget(
    [bounds.centerX, input.home.target[1] ?? 0, bounds.centerZ],
    distance,
    elevation,
    azimuth
  );
}

export function posesDiffer(a: CameraPose, b: CameraPose, epsilon = 0.01): boolean {
  return (
    Math.abs(a.position[0] - b.position[0]) > epsilon ||
    Math.abs(a.position[1] - b.position[1]) > epsilon ||
    Math.abs(a.position[2] - b.position[2]) > epsilon ||
    Math.abs(a.target[0] - b.target[0]) > epsilon ||
    Math.abs(a.target[1] - b.target[1]) > epsilon ||
    Math.abs(a.target[2] - b.target[2]) > epsilon
  );
}
