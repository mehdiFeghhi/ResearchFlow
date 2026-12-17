/**
 * Shared classical-document visual model and pure visual helpers for Galaxy.
 *
 * The pure section (dimensions, scale, open/highlight state, label priority
 * and collision placement) is used by the Three.js scene, the 2D fallback and
 * unit tests. The procedural texture/geometry builders at the bottom are only
 * invoked in the browser with a runtime Three.js module.
 */
import type * as ThreeNS from "three";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import { hashStringToUnit, nodeRadius, type GalaxyPosition } from "@/lib/galaxy/model";
import type { Vec3Tuple } from "./galaxy-camera";
import { GALAXY_THEMES, galaxyTheme, type GalaxyThemePalette } from "./galaxy-theme";
import type { ResolvedTheme } from "@/lib/theme";

export const DOCUMENT_GEOMETRY = {
  width: 1.36,
  height: 1.8,
  pageThickness: 0.14,
  boardThickness: 0.032,
  spineWidth: 0.11,
  leafInset: 0.03,
  hingeClosedAngle: -0.08,
  hingeOpenAngle: -0.36,
  focalScale: 1.16,
  minScale: 0.42,
  maxScale: 0.72,
  selectedScaleBoost: 1.35,
  hoverScaleBoost: 1.06,
  labelCanvasWidth: 512,
  labelCanvasHeight: 72
} as const;

export const DOCUMENT_PALETTE = {
  parchment: "#e7dcc0",
  agedLeaf: "#d8c8a4",
  inkBrown: "#2a2520",
  cloth: "#24344a",
  clothDeep: "#18273a",
  gold: "#b8955a",
  goldBright: "#e6c98f",
  ribbon: "#8f3b45",
  ivory: "#f6f0e2",
  lapis: "#60a5fa",
  turquoise: "#5eead4",
  deepSpace: "#040812"
} as const;

/** Deterministic document scale derived from the existing node semantics. */
export function documentScale(
  paper: GalaxyPaperDto,
  isFocal: boolean,
  degree = 0
): number {
  if (isFocal) return DOCUMENT_GEOMETRY.focalScale;
  const radius = nodeRadius(paper, false, degree);
  return (
    DOCUMENT_GEOMETRY.minScale +
    Math.min(
      DOCUMENT_GEOMETRY.maxScale - DOCUMENT_GEOMETRY.minScale,
      Math.max(0, radius - 0.28) * 0.9
    )
  );
}

/** Smooth open amount: focal and selected folios open to present the title leaf. */
export function documentOpenTarget(input: {
  readonly isFocal: boolean;
  readonly isSelected: boolean;
  readonly isHovered: boolean;
}): number {
  if (input.isFocal || input.isSelected) return 1;
  if (input.isHovered) return 0.55;
  return 0;
}

/** Interaction emphasis scale without changing layout coordinates. */
export function documentEmphasisScale(input: {
  readonly baseScale: number;
  readonly isFocal: boolean;
  readonly isSelected: boolean;
  readonly isHovered: boolean;
}): number {
  if (input.isFocal) return input.baseScale;
  if (input.isSelected) {
    return input.baseScale * DOCUMENT_GEOMETRY.selectedScaleBoost;
  }
  if (input.isHovered) return input.baseScale * DOCUMENT_GEOMETRY.hoverScaleBoost;
  return input.baseScale;
}

export type LabelCandidateInput = {
  readonly nodes: readonly GalaxyPaperDto[];
  readonly positions: ReadonlyMap<string, GalaxyPosition>;
  readonly edges?: readonly GalaxyEdgeDto[];
  readonly focalId: string;
  readonly selectedId: string | null;
  readonly hoveredId: string | null;
  readonly cameraPosition: Vec3Tuple;
  readonly limit: number;
};

/**
 * Rank paper labels by scholarly importance: selected/hovered/focal first,
 * then direct neighbors, then graph depth and camera distance. Deterministic
 * tie-breaking keeps dense graphs stable across frames/reloads.
 */
export function rankLabelCandidates(input: LabelCandidateInput): string[] {
  if (input.limit <= 0) return [];
  const depths = new Map<string, number>();
  if (input.focalId) {
    depths.set(input.focalId, 0);
    const frontier = [input.focalId];
    const nodeIds = new Set(input.nodes.map((node) => node.id));
    for (let depth = 1; depth <= 8 && frontier.length > 0; depth += 1) {
      const next: string[] = [];
      const frontierSet = new Set(frontier);
      for (const edge of input.edges ?? []) {
        for (const [a, b] of [
          [edge.sourcePaperId, edge.targetPaperId],
          [edge.targetPaperId, edge.sourcePaperId]
        ] as const) {
          if (frontierSet.has(a) && nodeIds.has(b) && !depths.has(b)) {
            depths.set(b, depth);
            next.push(b);
          }
        }
      }
      frontier.length = 0;
      frontier.push(...next);
    }
  }

  const ranked: Array<{ id: string; priority: number; depth: number; distance: number }> = [];
  for (const node of input.nodes) {
    const position = input.positions.get(node.id);
    if (!position) continue;
    const isSelected = input.selectedId === node.id;
    const isHovered = input.hoveredId === node.id;
    const isFocal = input.focalId === node.id;
    const depth = depths.get(node.id) ?? 99;
    const priority = isSelected ? 0 : isHovered ? 1 : isFocal ? 2 : depth === 1 ? 3 : 4;
    const dx = position.x - input.cameraPosition[0];
    const dy = position.y - input.cameraPosition[1];
    const dz = position.z - input.cameraPosition[2];
    ranked.push({
      id: node.id,
      priority,
      depth,
      distance: Math.hypot(dx, dy, dz)
    });
  }

  ranked.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.depth !== b.depth) return a.depth - b.depth;
    if (Math.abs(a.distance - b.distance) > 1e-6) return a.distance - b.distance;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return ranked.slice(0, input.limit).map((entry) => entry.id);
}

export type LabelRect = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding: number
): boolean {
  return (
    a.x < b.x + b.width + padding &&
    a.x + a.width + padding > b.x &&
    a.y < b.y + b.height + padding &&
    a.y + a.height + padding > b.y
  );
}

/**
 * Greedy label placement in priority order. Higher-priority labels are placed
 * first; lower-priority labels that collide are suppressed (not piled up).
 */
export function placeLabelRects(
  ordered: readonly LabelRect[],
  padding = 6
): string[] {
  const accepted: LabelRect[] = [];
  for (const candidate of ordered) {
    if (
      candidate.width <= 0 ||
      candidate.height <= 0 ||
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.y)
    ) {
      continue;
    }
    if (accepted.some((placed) => rectsOverlap(placed, candidate, padding))) {
      continue;
    }
    accepted.push(candidate);
  }
  return accepted.map((entry) => entry.id);
}

export function truncateLabelTitle(title: string, maxChars = 44): string {
  const normalized = title.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  const cut = Math.max(1, maxChars - 1);
  return `${normalized.slice(0, cut).trimEnd()}…`;
}

/** Wrap a title into at most `maxLines` lines for title-leaf typography. */
export function wrapTitleLines(
  title: string,
  maxCharsPerLine: number,
  maxLines: number
): string[] {
  const words = title.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
    current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1] ?? "";
    lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxCharsPerLine - 1)).trimEnd()}…`;
  }
  return lines;
}

/** Dash/gap pattern in world units for a relationship style. */
export function relationshipDash(
  dash: readonly number[],
  scale = 0.18
): { readonly dashSize: number; readonly gapSize: number; readonly dashed: boolean } {
  if (dash.length === 0) return { dashSize: 0, gapSize: 0, dashed: false };
  return {
    dashed: true,
    dashSize: Math.max(0.08, (dash[0] ?? 2) * scale),
    gapSize: Math.max(0.12, (dash[1] ?? 4) * scale)
  };
}

/** Edge attachment offset from a folio center toward its neighbour. */
export function edgeAttachmentOffset(scale: number): number {
  return Math.max(0.28, Math.min(0.95, scale * 0.62));
}

/** Deterministic small orientation variation so folios feel physical. */
export function documentOrientationSeed(paperId: string): {
  readonly yawOffset: number;
  readonly pitch: number;
  readonly roll: number;
} {
  return {
    yawOffset: (hashStringToUnit(`${paperId}:yaw`) - 0.5) * 0.34,
    pitch: (hashStringToUnit(`${paperId}:pitch`) - 0.5) * 0.14,
    roll: (hashStringToUnit(`${paperId}:roll`) - 0.5) * 0.12
  };
}

/* ------------------------------------------------------------------------- */
/* Three.js runtime builders                                                  */
/* ------------------------------------------------------------------------- */

function drawStarRosette(
  context: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  color: string,
  opacity = 1
): void {
  context.save();
  context.globalAlpha = opacity;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 1.4;
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const x1 = cx + Math.cos(angle) * inner;
    const y1 = cy + Math.sin(angle) * inner;
    const x2 = cx + Math.cos(angle) * outer;
    const y2 = cy + Math.sin(angle) * outer;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }
  context.beginPath();
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2 - Math.PI / 2;
    const radius = index % 2 === 0 ? outer * 0.56 : inner * 0.7;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.globalAlpha = opacity * 0.35;
  context.fill();
  context.restore();
}

function drawParchmentGround(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: string
): void {
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#efe5cc");
  gradient.addColorStop(0.52, DOCUMENT_PALETTE.parchment);
  gradient.addColorStop(1, "#d4c29d");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  // Deterministic fibre/age speckle.
  context.save();
  for (let index = 0; index < 70; index += 1) {
    const u = hashStringToUnit(`${seed}:fx:${index}`);
    const v = hashStringToUnit(`${seed}:fy:${index}`);
    const length = 8 + hashStringToUnit(`${seed}:fl:${index}`) * 34;
    context.strokeStyle =
      index % 3 === 0 ? "rgba(120, 96, 62, 0.07)" : "rgba(255, 252, 240, 0.12)";
    context.lineWidth = 0.8;
    context.beginPath();
    context.moveTo(u * width, v * height);
    context.lineTo(u * width + length, v * height + (hashStringToUnit(`${seed}:fs:${index}`) - 0.5) * 3);
    context.stroke();
  }
  context.restore();

  // Edge age shading.
  const shade = context.createLinearGradient(0, 0, width, 0);
  shade.addColorStop(0, "rgba(86, 63, 34, 0.26)");
  shade.addColorStop(0.055, "rgba(86, 63, 34, 0)");
  shade.addColorStop(0.94, "rgba(86, 63, 34, 0)");
  shade.addColorStop(1, "rgba(86, 63, 34, 0.2)");
  context.fillStyle = shade;
  context.fillRect(0, 0, width, height);
}

/** Title-leaf texture: parchment, illumination border, rosette and canonical metadata. */
export function makeTitleLeafTexture(
  THREE: typeof ThreeNS,
  paper: GalaxyPaperDto
): ThreeNS.CanvasTexture {
  const width = 512;
  const height = 736;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    drawParchmentGround(context, width, height, paper.id);

    // Illuminated frame: double antique-gold rule with corner lozenges.
    context.strokeStyle = DOCUMENT_PALETTE.gold;
    context.globalAlpha = 0.85;
    context.lineWidth = 3;
    context.strokeRect(22, 22, width - 44, height - 44);
    context.globalAlpha = 0.55;
    context.lineWidth = 1;
    context.strokeRect(34, 34, width - 68, height - 68);
    context.globalAlpha = 1;
    for (const [cx, cy] of [
      [22, 22],
      [width - 22, 22],
      [22, height - 22],
      [width - 22, height - 22]
    ] as const) {
      context.save();
      context.translate(cx, cy);
      context.rotate(Math.PI / 4);
      context.fillStyle = DOCUMENT_PALETTE.gold;
      context.globalAlpha = 0.9;
      context.fillRect(-5, -5, 10, 10);
      context.fillStyle = DOCUMENT_PALETTE.parchment;
      context.fillRect(-2.2, -2.2, 4.4, 4.4);
      context.restore();
    }

    drawStarRosette(context, width / 2, 86, 26, 10, DOCUMENT_PALETTE.gold, 0.9);

    // Title in scholarly serif typography.
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillStyle = DOCUMENT_PALETTE.inkBrown;
    const titleLines = wrapTitleLines(paper.title, 26, 6);
    const titleSize = titleLines.length > 4 ? 34 : titleLines.length > 3 ? 38 : 42;
    context.font = `600 ${titleSize}px Georgia, "Iowan Old Style", "Times New Roman", serif`;
    let cursorY = 132;
    for (const line of titleLines) {
      context.fillText(line, width / 2, cursorY);
      cursorY += titleSize * 1.24;
    }

    // Gold rule between title and authorship.
    cursorY = Math.max(cursorY + 14, 372);
    context.strokeStyle = DOCUMENT_PALETTE.gold;
    context.globalAlpha = 0.8;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(width / 2 - 96, cursorY);
    context.lineTo(width / 2 + 96, cursorY);
    context.stroke();
    context.globalAlpha = 1;
    drawStarRosette(context, width / 2, cursorY, 8, 3.4, DOCUMENT_PALETTE.gold, 0.9);

    // Authors.
    const authors =
      paper.authors.length > 2
        ? `${paper.authors.slice(0, 2).join(", ")} et al.`
        : paper.authors.join(", ");
    context.fillStyle = "rgba(42, 37, 32, 0.84)";
    context.font = 'italic 24px Georgia, "Iowan Old Style", "Times New Roman", serif';
    const authorLines = wrapTitleLines(authors || "", 34, 2);
    cursorY += 34;
    for (const line of authorLines) {
      context.fillText(line, width / 2, cursorY);
      cursorY += 30;
    }

    // Venue / year imprint.
    const imprint = [paper.venue, paper.year ? String(paper.year) : null]
      .filter(Boolean)
      .join(" · ");
    if (imprint) {
      context.fillStyle = "rgba(42, 37, 32, 0.68)";
      context.font = '600 18px Georgia, "Iowan Old Style", "Times New Roman", serif';
      context.fillText(imprint.toUpperCase(), width / 2, height - 96, width - 110);
    }

    // Bottom fleuron.
    context.strokeStyle = DOCUMENT_PALETTE.gold;
    context.globalAlpha = 0.7;
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(width / 2 - 42, height - 62);
    context.lineTo(width / 2 - 10, height - 62);
    context.moveTo(width / 2 + 10, height - 62);
    context.lineTo(width / 2 + 42, height - 62);
    context.stroke();
    context.globalAlpha = 1;
    drawStarRosette(context, width / 2, height - 62, 8, 3, DOCUMENT_PALETTE.gold, 0.85);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export type LabelLayout = {
  readonly lines: readonly string[];
  readonly canvasHeight: number;
  readonly aspect: number;
  readonly fontSize: number;
};

/** Label plate geometry/lines: complete titles wrap to at most three lines. */
export function labelLayoutForTitle(title: string): LabelLayout {
  const lines = wrapTitleLines(title, 46, 3);
  const canvasHeight = lines.length === 1 ? 72 : lines.length === 2 ? 112 : 150;
  return {
    lines,
    canvasHeight,
    aspect: canvasHeight / DOCUMENT_GEOMETRY.labelCanvasWidth,
    fontSize: lines.length === 3 ? 24 : 26
  };
}

/** Billboard label plate: dark scholarly plate with a gold rule and accent bookmark. */
export function makeLabelTexture(
  THREE: typeof ThreeNS,
  title: string,
  accent: string,
  plate: GalaxyThemePalette["labelPlate"] = GALAXY_THEMES.dark.labelPlate
): ThreeNS.CanvasTexture {
  const width = DOCUMENT_GEOMETRY.labelCanvasWidth;
  const layout = labelLayoutForTitle(title);
  const height = layout.canvasHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, width, height);
    const plateFill = context.createLinearGradient(0, 0, 0, height);
    plateFill.addColorStop(0, plate.bgTop);
    plateFill.addColorStop(1, plate.bgBottom);
    context.fillStyle = plateFill;
    context.beginPath();
    if (typeof context.roundRect === "function") context.roundRect(3, 6, width - 6, height - 12, 8);
    else context.rect(3, 6, width - 6, height - 12);
    context.fill();
    context.strokeStyle = plate.border;
    context.lineWidth = 1.4;
    context.stroke();
    context.fillStyle = accent;
    context.fillRect(12, 16, 4, height - 32);
    context.fillStyle = plate.text;
    context.font = `600 ${layout.fontSize}px Georgia, "Iowan Old Style", "Times New Roman", serif`;
    context.textBaseline = "middle";
    const lineHeight = layout.fontSize + 5;
    const startY = height / 2 - ((layout.lines.length - 1) * lineHeight) / 2 + 1;
    layout.lines.forEach((line, index) => {
      context.fillText(line, 26, startY + index * lineHeight, width - 44);
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Relationship glyph texture, shared by type and tinted through sprite material color. */
export function makeGlyphTexture(
  THREE: typeof ThreeNS,
  glyph: string,
  plate: GalaxyThemePalette["glyphPlate"] = GALAXY_THEMES.dark.glyphPlate
): ThreeNS.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, 64, 64);
    context.fillStyle = plate.bg;
    context.beginPath();
    if (typeof context.roundRect === "function") context.roundRect(8, 12, 48, 40, 8);
    else context.rect(8, 12, 48, 40);
    context.fill();
    context.strokeStyle = plate.border;
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = "#ffffff";
    context.font = '600 28px Georgia, "Iowan Old Style", "Times New Roman", serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(glyph, 32, 33);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export type DocumentResources = {
  readonly geometries: {
    readonly body: ThreeNS.BufferGeometry;
    readonly pageBlock: ThreeNS.BoxGeometry;
    readonly leaf: ThreeNS.PlaneGeometry;
    readonly frame: ThreeNS.BufferGeometry;
    readonly arrow: ThreeNS.ConeGeometry;
  };
  readonly materials: {
    readonly body: ThreeNS.MeshStandardMaterial;
    readonly pageBlock: ThreeNS.MeshStandardMaterial;
    readonly focusFrame: ThreeNS.LineBasicMaterial;
    readonly hoverFrame: ThreeNS.LineBasicMaterial;
    readonly arrow: ThreeNS.MeshBasicMaterial;
  };
  readonly dispose: () => void;
};

type BodyAccumulator = {
  readonly positions: number[];
  readonly normals: number[];
  readonly colors: number[];
};

function appendGeometry(
  THREE: typeof ThreeNS,
  target: BodyAccumulator,
  geometry: ThreeNS.BufferGeometry,
  color: string
): void {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
  const positions = nonIndexed.getAttribute("position");
  const normals = nonIndexed.getAttribute("normal");
  const tint = new THREE.Color(color);
  for (let index = 0; index < positions.count; index += 1) {
    target.positions.push(positions.getX(index), positions.getY(index), positions.getZ(index));
    if (normals) {
      target.normals.push(normals.getX(index), normals.getY(index), normals.getZ(index));
    } else {
      target.normals.push(0, 1, 0);
    }
    target.colors.push(tint.r, tint.g, tint.b);
  }
  if (nonIndexed !== geometry) nonIndexed.dispose();
  geometry.dispose();
}

/**
 * One vertex-colored folio body combines the back board, spine, gilt bands and
 * bookmark ribbon into a single draw call, preserving distinct scholarly
 * materials without per-part draw-call overhead.
 */
function buildDocumentBodyGeometry(THREE: typeof ThreeNS): ThreeNS.BufferGeometry {
  const { width, height, pageThickness, boardThickness, spineWidth } = DOCUMENT_GEOMETRY;
  const accumulator: BodyAccumulator = { positions: [], normals: [], colors: [] };

  // Cover board (book cloth).
  const board = new THREE.BoxGeometry(width, height, boardThickness);
  board.translate(0, 0, -(pageThickness / 2 + boardThickness / 2));
  appendGeometry(THREE, accumulator, board, DOCUMENT_PALETTE.cloth);

  // Spine/binding strip (deeper cloth).
  const spine = new THREE.BoxGeometry(
    spineWidth,
    height + 0.02,
    pageThickness + boardThickness * 2 + 0.01
  );
  spine.translate(-width / 2 + spineWidth / 2, 0, 0);
  appendGeometry(THREE, accumulator, spine, DOCUMENT_PALETTE.clothDeep);

  // Two antique-gold binding bands.
  for (const y of [height * 0.3, -height * 0.3]) {
    const band = new THREE.BoxGeometry(
      spineWidth + 0.008,
      0.045,
      pageThickness + boardThickness * 2 + 0.022
    );
    band.translate(-width / 2 + spineWidth / 2, y, 0);
    appendGeometry(THREE, accumulator, band, DOCUMENT_PALETTE.gold);
  }

  // Bookmark ribbon below the page block.
  const ribbon = new THREE.PlaneGeometry(0.07, 0.44);
  ribbon.translate(width * 0.18, -height / 2 - 0.16, pageThickness / 2 + 0.02);
  appendGeometry(THREE, accumulator, ribbon, DOCUMENT_PALETTE.ribbon);

  const body = new THREE.BufferGeometry();
  body.setAttribute("position", new THREE.Float32BufferAttribute(accumulator.positions, 3));
  body.setAttribute("normal", new THREE.Float32BufferAttribute(accumulator.normals, 3));
  body.setAttribute("color", new THREE.Float32BufferAttribute(accumulator.colors, 3));
  body.computeBoundingSphere();
  return body;
}

/** Shared geometries/materials for one graph build (disposed on rebuild/unmount). */
export function createDocumentResources(
  THREE: typeof ThreeNS,
  quality: "low" | "balanced",
  theme: ResolvedTheme = "dark"
): DocumentResources {
  const { width, height, pageThickness, boardThickness, spineWidth, leafInset } =
    DOCUMENT_GEOMETRY;
  const leafWidth = width - spineWidth - leafInset * 2;
  const leafHeight = height - 0.06;

  const body = buildDocumentBodyGeometry(THREE);
  const pageBlock = new THREE.BoxGeometry(
    width - spineWidth - 0.05,
    height - 0.07,
    pageThickness
  );
  const leaf = new THREE.PlaneGeometry(leafWidth, leafHeight);
  leaf.translate(leafWidth / 2, 0, 0);

  // Corner-bracket selection frame (no circles/spheres anywhere on a paper).
  const framePoints: number[] = [];
  const frameW = width + 0.24;
  const frameH = height + 0.2;
  const halfW = frameW / 2;
  const halfH = frameH / 2;
  const tickX = 0.2;
  const tickY = 0.18;
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      framePoints.push(
        sx * halfW,
        sy * halfH,
        0,
        sx * (halfW - tickX),
        sy * halfH,
        0,
        sx * halfW,
        sy * halfH,
        0,
        sx * halfW,
        sy * (halfH - tickY),
        0
      );
    }
  }
  const frame = new THREE.BufferGeometry();
  frame.setAttribute("position", new THREE.Float32BufferAttribute(framePoints, 3));
  const arrow = new THREE.ConeGeometry(0.085, 0.26, 6);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.14
  });
  const pageMaterial = new THREE.MeshStandardMaterial({
    color: DOCUMENT_PALETTE.agedLeaf,
    roughness: 0.92,
    metalness: 0
  });
  const palette = galaxyTheme(theme);
  const focusFrameMaterial = new THREE.LineBasicMaterial({
    color: palette.frames.focus,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });
  const hoverFrameMaterial = new THREE.LineBasicMaterial({
    color: palette.frames.hover,
    transparent: true,
    opacity: 0.82,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });
  const arrowMaterial = new THREE.MeshBasicMaterial({
    color: palette.frames.arrow,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false
  });

  void quality;
  void boardThickness;

  return {
    geometries: { body, pageBlock, leaf, frame, arrow },
    materials: {
      body: bodyMaterial,
      pageBlock: pageMaterial,
      focusFrame: focusFrameMaterial,
      hoverFrame: hoverFrameMaterial,
      arrow: arrowMaterial
    },
    dispose: () => {
      body.dispose();
      pageBlock.dispose();
      leaf.dispose();
      frame.dispose();
      arrow.dispose();
      bodyMaterial.dispose();
      pageMaterial.dispose();
      focusFrameMaterial.dispose();
      hoverFrameMaterial.dispose();
      arrowMaterial.dispose();
    }
  };
}
