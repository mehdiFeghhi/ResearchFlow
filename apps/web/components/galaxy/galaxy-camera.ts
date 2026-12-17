/**
 * Deterministic Galaxy camera framing and transition helpers.
 *
 * These functions are pure math over tuples so the scene engine and unit tests
 * share one source of truth for overview framing, focus approaches, zoom and
 * reduced-motion targets.
 */

export type Vec3Tuple = readonly [number, number, number];

export const GALAXY_CAMERA = {
  fov: 48,
  near: 0.1,
  far: 260,
  minDistance: 2.2,
  maxDistance: 42,
  overviewDistance: 19.5,
  overviewHeight: 7.2,
  focusDistance: 8.0,
  focusMinDistance: 6.4,
  focusMaxDistance: 30,
  transitionMs: 720,
  zoomTransitionMs: 320,
  restoreTransitionMs: 520
} as const;

/**
 * Aspect-aware framing factor. Wide desktop stages use the establishing
 * distance; narrow/mobile stages pull back so the focal folio and its
 * neighborhood stay composed rather than cropped.
 */
export function fitFactorForAspect(aspect: number): number {
  const safe = Math.max(aspect, 0.35);
  if (safe >= 0.85) return 1;
  return Math.min(1.9, Math.pow(0.85 / safe, 0.6));
}

export type CameraFraming = {
  readonly position: Vec3Tuple;
  readonly target: Vec3Tuple;
  readonly fitFactor: number;
};

/** Establishing overview: slightly elevated classical-atlas view of origin. */
export function computeOverviewCamera(aspect: number): CameraFraming {
  const fitFactor = fitFactorForAspect(aspect);
  const distance = GALAXY_CAMERA.overviewDistance * fitFactor;
  const height = GALAXY_CAMERA.overviewHeight * fitFactor;
  const z = Math.sqrt(Math.max(distance * distance - height * height, 1));
  return {
    position: [0, height, z],
    target: [0, 0, 0],
    fitFactor
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Focus approach: keeps the current viewing direction for spatial continuity
 * while moving to a readable distance around the selected paper. Contextual
 * neighbors stay inside the frame because the distance is bounded.
 */
export function computeFocusCamera(input: {
  readonly target: Vec3Tuple;
  readonly currentPosition: Vec3Tuple;
  readonly currentTarget: Vec3Tuple;
  readonly fitFactor: number;
  readonly selectedScale?: number;
}): { readonly position: Vec3Tuple; readonly target: Vec3Tuple } {
  let dx = input.currentPosition[0] - input.currentTarget[0];
  let dy = input.currentPosition[1] - input.currentTarget[1];
  let dz = input.currentPosition[2] - input.currentTarget[2];
  let length = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(length) || length < 1e-3) {
    dx = 0;
    dy = 0.34;
    dz = 0.94;
    length = Math.hypot(dx, dy, dz);
  }
  dx /= length;
  dy /= length;
  dz /= length;

  const emphasis = clamp(input.selectedScale ?? 1, 0.85, 1.25);
  const distance = clamp(
    (GALAXY_CAMERA.focusDistance * input.fitFactor) / emphasis,
    GALAXY_CAMERA.focusMinDistance * input.fitFactor,
    GALAXY_CAMERA.focusMaxDistance
  );
  const target = input.target;
  return {
    target: [target[0], target[1], target[2]],
    position: [
      target[0] + dx * distance,
      target[1] + dy * distance,
      target[2] + dz * distance
    ]
  };
}

/** Zoom around the current target, clamped to the orbit distance bounds. */
export function computeZoomCamera(input: {
  readonly currentPosition: Vec3Tuple;
  readonly currentTarget: Vec3Tuple;
  readonly factor: number;
  readonly minDistance?: number;
  readonly maxDistance?: number;
}): { readonly position: Vec3Tuple; readonly target: Vec3Tuple } {
  const minDistance = input.minDistance ?? GALAXY_CAMERA.minDistance;
  const maxDistance = input.maxDistance ?? GALAXY_CAMERA.maxDistance;
  const offset: [number, number, number] = [
    input.currentPosition[0] - input.currentTarget[0],
    input.currentPosition[1] - input.currentTarget[1],
    input.currentPosition[2] - input.currentTarget[2]
  ];
  const currentLength = Math.hypot(offset[0], offset[1], offset[2]);
  const safeLength = currentLength > 1e-4 ? currentLength : GALAXY_CAMERA.focusDistance;
  const nextLength = clamp(
    (Number.isFinite(input.factor) && input.factor > 0 ? input.factor : 1) * safeLength,
    minDistance,
    maxDistance
  );
  const scale = nextLength / safeLength;
  return {
    target: [
      input.currentTarget[0],
      input.currentTarget[1],
      input.currentTarget[2]
    ],
    position: [
      input.currentTarget[0] + offset[0] * scale,
      input.currentTarget[1] + offset[1] * scale,
      input.currentTarget[2] + offset[2] * scale
    ]
  };
}

/** Camera restore uses the stored state verbatim, clamped to safe bounds. */
export function computeRestoreCamera(input: {
  readonly position: Vec3Tuple;
  readonly target: Vec3Tuple;
}): { readonly position: Vec3Tuple; readonly target: Vec3Tuple } {
  const offset: [number, number, number] = [
    input.position[0] - input.target[0],
    input.position[1] - input.target[1],
    input.position[2] - input.target[2]
  ];
  const length = Math.hypot(offset[0], offset[1], offset[2]);
  if (length < 1e-4) {
    return { position: input.position, target: input.target };
  }
  const clamped = clamp(length, GALAXY_CAMERA.minDistance, GALAXY_CAMERA.maxDistance);
  const scale = clamped / length;
  return {
    target: [input.target[0], input.target[1], input.target[2]],
    position: [
      input.target[0] + offset[0] * scale,
      input.target[1] + offset[1] * scale,
      input.target[2] + offset[2] * scale
    ]
  };
}
