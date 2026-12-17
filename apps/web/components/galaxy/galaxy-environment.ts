/**
 * Classical celestial-atlas environment for Galaxy.
 *
 * Composes a deep atlas sky plate, deterministic parallax star/dust layers,
 * faint engraved cartography and restrained warm/cool lighting. No spheres or
 * planet-like bodies are used; depth comes from the sky plate, parallax point
 * layers, atmospheric fog and the paper field itself.
 */
import type * as ThreeNS from "three";
import { DOCUMENT_PALETTE } from "./galaxy-paper";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic atlas sky plate used as `scene.background`. */
export function createGalaxySkyTexture(
  THREE: typeof ThreeNS,
  quality: "low" | "balanced"
): ThreeNS.CanvasTexture {
  const width = quality === "low" ? 768 : 1024;
  const height = quality === "low" ? 480 : 640;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");

  if (context) {
    const ground = context.createLinearGradient(0, 0, width, height);
    ground.addColorStop(0, "#030711");
    ground.addColorStop(0.45, "#071120");
    ground.addColorStop(0.78, "#0b1b33");
    ground.addColorStop(1, "#06101f");
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);

    // Restrained nebular washes (lapis + turquoise), never neon.
    const washes: Array<{ x: number; y: number; r: number; color: string }> = [
      { x: width * 0.2, y: height * 0.26, r: width * 0.42, color: "rgba(45, 212, 191, 0.075)" },
      { x: width * 0.82, y: height * 0.3, r: width * 0.44, color: "rgba(96, 165, 250, 0.085)" },
      { x: width * 0.58, y: height * 0.86, r: width * 0.5, color: "rgba(59, 82, 148, 0.11)" }
    ];
    for (const wash of washes) {
      const gradient = context.createRadialGradient(wash.x, wash.y, 4, wash.x, wash.y, wash.r);
      gradient.addColorStop(0, wash.color);
      gradient.addColorStop(0.55, wash.color.replace(/0\.\d+\)/, "0.028)"));
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    }

    // Engraved celestial cartography: astrolabe rings, meridian arcs, ticks.
    const cx = width * 0.53;
    const cy = height * 0.5;
    context.save();
    context.lineWidth = 1;
    context.strokeStyle = "rgba(196, 178, 138, 0.075)";
    for (const radius of [width * 0.19, width * 0.27, width * 0.34, width * 0.42]) {
      context.beginPath();
      context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.stroke();
    }
    context.strokeStyle = "rgba(184, 205, 235, 0.055)";
    for (let index = 0; index < 72; index += 1) {
      const angle = (index / 72) * Math.PI * 2;
      const inner = width * (index % 6 === 0 ? 0.305 : 0.322);
      const outer = width * 0.34;
      context.beginPath();
      context.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      context.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      context.stroke();
    }
    // Tilted ecliptic band and faint coordinate graticule.
    context.strokeStyle = "rgba(196, 178, 138, 0.06)";
    for (const scale of [0.62, 0.84, 1.06, 1.26]) {
      context.beginPath();
      context.ellipse(cx, cy, width * 0.39 * scale, width * 0.16 * scale, -0.38, 0, Math.PI * 2);
      context.stroke();
    }
    context.strokeStyle = "rgba(184, 205, 235, 0.04)";
    for (let index = -4; index <= 4; index += 1) {
      const x = cx + (index / 4) * width * 0.38;
      context.beginPath();
      context.moveTo(x, 0);
      context.quadraticCurveTo(x + width * 0.03, cy, x, height);
      context.stroke();
    }
    // Fine horizon arc.
    context.strokeStyle = "rgba(196, 178, 138, 0.05)";
    context.beginPath();
    context.ellipse(width * 0.5, height * 1.08, width * 0.62, height * 0.46, 0, Math.PI, Math.PI * 2);
    context.stroke();
    context.restore();

    // Deterministic far star specks baked into the plate.
    const random = mulberry32(0x51a7a5);
    for (let index = 0; index < (quality === "low" ? 110 : 190); index += 1) {
      const x = random() * width;
      const y = random() * height;
      const radius = 0.4 + random() * 0.9;
      const alpha = 0.12 + random() * 0.34;
      context.fillStyle = index % 5 === 0 ? `rgba(246, 224, 178, ${alpha})` : `rgba(211, 227, 255, ${alpha})`;
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }

    // Vignette keeps chrome and labels legible over the plate.
    const vignette = context.createRadialGradient(
      width * 0.5,
      height * 0.48,
      width * 0.22,
      width * 0.5,
      height * 0.5,
      width * 0.72
    );
    vignette.addColorStop(0, "rgba(4, 8, 18, 0)");
    vignette.addColorStop(1, "rgba(2, 5, 12, 0.62)");
    context.fillStyle = vignette;
    context.fillRect(0, 0, width, height);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export type GalaxyStarLayers = {
  readonly group: ThreeNS.Group;
  readonly layers: Array<{
    readonly points: ThreeNS.Points;
    readonly drift: number;
    readonly phase: number;
  }>;
  readonly dispose: () => void;
};

/** Three deterministic depth layers: near dust, mid stars, far star field. */
export function createGalaxyStarLayers(
  THREE: typeof ThreeNS,
  quality: "low" | "balanced"
): GalaxyStarLayers {
  const group = new THREE.Group();
  const layers: GalaxyStarLayers["layers"] = [];
  const resources: Array<{ dispose: () => void }> = [];
  const low = quality === "low";

  // Soft circular star sprite so points never render as square pixels.
  const starCanvas = document.createElement("canvas");
  starCanvas.width = 64;
  starCanvas.height = 64;
  const starContext = starCanvas.getContext("2d");
  if (starContext) {
    const gradient = starContext.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.28, "rgba(255,255,255,0.85)");
    gradient.addColorStop(0.62, "rgba(255,255,255,0.22)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    starContext.fillStyle = gradient;
    starContext.fillRect(0, 0, 64, 64);
  }
  const starTexture = new THREE.CanvasTexture(starCanvas);
  starTexture.colorSpace = THREE.SRGBColorSpace;
  starTexture.needsUpdate = true;
  resources.push(starTexture);

  const buildLayer = (options: {
    readonly count: number;
    readonly seed: number;
    readonly minRadius: number;
    readonly maxRadius: number;
    readonly size: number;
    readonly opacity: number;
    readonly color: string;
    readonly flatten: number;
    readonly drift: number;
    readonly phase: number;
  }) => {
    const random = mulberry32(options.seed);
    const positions = new Float32Array(options.count * 3);
    for (let index = 0; index < options.count; index += 1) {
      const radius = options.minRadius + random() * (options.maxRadius - options.minRadius);
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[index * 3 + 1] = radius * Math.cos(phi) * options.flatten;
      positions[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: options.color,
      map: starTexture,
      alphaTest: 0.015,
      size: options.size,
      sizeAttenuation: true,
      transparent: true,
      opacity: options.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    group.add(points);
    layers.push({ points, drift: options.drift, phase: options.phase });
    resources.push(geometry, material);
  };

  // Far field: dense ivory/blue star dust.
  buildLayer({
    count: low ? 320 : 720,
    seed: 0x1a2b3c,
    minRadius: 44,
    maxRadius: 96,
    size: low ? 0.34 : 0.26,
    opacity: 0.78,
    color: "#dbe7ff",
    flatten: 0.82,
    drift: 0.004,
    phase: 0
  });
  // Mid layer: cooler lapis stars.
  buildLayer({
    count: low ? 80 : 170,
    seed: 0x2b3c4d,
    minRadius: 26,
    maxRadius: 62,
    size: low ? 0.4 : 0.32,
    opacity: 0.5,
    color: "#a9cbff",
    flatten: 0.74,
    drift: -0.006,
    phase: 1.4
  });
  // Near layer: sparse warm foreground dust that gives parallax over papers.
  buildLayer({
    count: low ? 36 : 84,
    seed: 0x3c4d5e,
    minRadius: 9,
    maxRadius: 30,
    size: low ? 0.18 : 0.14,
    opacity: 0.32,
    color: "#f2e3c2",
    flatten: 0.62,
    drift: 0.011,
    phase: 2.7
  });

  return {
    group,
    layers,
    dispose: () => {
      for (const resource of resources) resource.dispose();
      group.clear();
    }
  };
}

/** Restrained warm-key / cool-rim lighting for parchment and cloth materials. */
export function createGalaxyLights(
  THREE: typeof ThreeNS,
  scene: ThreeNS.Scene
): ThreeNS.Light[] {
  const hemisphere = new THREE.HemisphereLight(0xfff1d8, 0x0d1729, 0.85);
  scene.add(hemisphere);

  const key = new THREE.DirectionalLight(0xffe9c4, 2.15);
  key.position.set(6.5, 9.5, 8.5);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0x8ab8ff, 0.72);
  fill.position.set(-8, -3, -7);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0x5eead4, 0.42);
  rim.position.set(-2, 5, -9);
  scene.add(rim);

  return [hemisphere, key, fill, rim];
}

export const GALAXY_SKY = {
  fogColor: 0x050b18,
  fogDensity: 0.011,
  clearColor: DOCUMENT_PALETTE.deepSpace
} as const;
