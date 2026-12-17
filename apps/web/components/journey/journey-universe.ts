import type * as ThreeNS from "three";
import type { AtlasNode } from "@/components/journey/journey-model";

/**
 * The Living Persian Carpet — the Research Journey as an infinite woven world.
 *
 * The scene is a projection of the canonical Journey snapshot. The polar layout
 * is read as concentric carpet regions: a layered Toranj at the centre, an
 * Isfahan/Qom floral field, Bakhtiari-style garden divisions across the
 * researcher rings, and a Qashqai-inspired geometric belt continuing into the
 * horizon. No rectangular boundary, platform, duplicate resource, or invented
 * relationship exists here.
 *
 * The three art directions remain coherent variations of that one grammar:
 *  - Tabriz: dense court medallion, heavier gold relief, richer field.
 *  - Isfahan: airy floral scrollwork, lighter palette, smaller lotus core.
 *  - Kashan: bold star medallion, stronger geometric belt, deeper contrast.
 */

export type ArtDirection = "tabriz" | "isfahan" | "kashan";

export const JOURNEY_ART_DIRECTION: ArtDirection = "tabriz";

export type EffectiveQuality = "high" | "balanced" | "low";

export type UniverseEnvironment = {
  group: ThreeNS.Group;
  floorY: (node: AtlasNode) => number;
  animations: Array<(time: number, delta: number) => void>;
  camera: {
    position: [number, number, number];
    target: [number, number, number];
  };
  fogColor: number;
  fogDensity: number;
  shadows: { enabled: boolean; mapSize: number; extent: number };
  stats: { ornaments: number; stitches: number };
  /** Close-range ornament revealed by the renderer's distance LOD. */
  micro: ThreeNS.Group;
  /** Muqarnas-inspired glazed illumination crown; separate for quality LOD. */
  illumination: ThreeNS.Group;
  skyColor: number;
};

export const CARPET_SURFACE = 0.32;
const DETAIL_RADIUS = 148;
const OUTER_RADIUS = 1500;
const CORE_RADIUS = 34;
const MAJOR_RINGS = [12, 21, 30, 40] as const;

type Palette = {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fog: string;
  fieldCenter: string;
  fieldMid: string;
  fieldOuter: string;
  fieldDeep: string;
  royal: string;
  indigo: string;
  lapis: string;
  gold: string;
  goldDark: string;
  ivory: string;
  turquoise: string;
  turquoiseLight: string;
  amethyst: string;
  emerald: string;
  accent: string;
  medallion: string;
  medallionAlt: string;
};

const PALETTES: Record<ArtDirection, Palette> = {
  tabriz: {
    skyTop: "#06101e",
    skyMid: "#0b1c32",
    skyHorizon: "#1a3450",
    fog: "#0c1d32",
    fieldCenter: "#123250",
    fieldMid: "#0d2741",
    fieldOuter: "#091d33",
    fieldDeep: "#071525",
    royal: "#1f486f",
    indigo: "#12243f",
    lapis: "#133254",
    gold: "#c2a167",
    goldDark: "#7c6138",
    ivory: "#ece2c8",
    turquoise: "#3fd0c2",
    turquoiseLight: "#8be8dc",
    amethyst: "#a294d0",
    emerald: "#62bca9",
    accent: "#a85a66",
    medallion: "#112c4d",
    medallionAlt: "#0d223d"
  },
  isfahan: {
    skyTop: "#071426",
    skyMid: "#0d2440",
    skyHorizon: "#20425f",
    fog: "#10273f",
    fieldCenter: "#173b5d",
    fieldMid: "#112d4b",
    fieldOuter: "#0c223b",
    fieldDeep: "#08182b",
    royal: "#27557f",
    indigo: "#142747",
    lapis: "#163a5c",
    gold: "#cbb27a",
    goldDark: "#826c43",
    ivory: "#f0e7d0",
    turquoise: "#52d9ce",
    turquoiseLight: "#a4f1e7",
    amethyst: "#ada1d8",
    emerald: "#70c9b9",
    accent: "#6f96c8",
    medallion: "#1a456a",
    medallionAlt: "#143557"
  },
  kashan: {
    skyTop: "#06111f",
    skyMid: "#0a1c32",
    skyHorizon: "#193650",
    fog: "#0c1f36",
    fieldCenter: "#11304d",
    fieldMid: "#0c253e",
    fieldOuter: "#081c30",
    fieldDeep: "#061322",
    royal: "#1d456b",
    indigo: "#101f3b",
    lapis: "#11304f",
    gold: "#c6a263",
    goldDark: "#6f5731",
    ivory: "#eee4ca",
    turquoise: "#34bdb5",
    turquoiseLight: "#84e3d7",
    amethyst: "#958bcb",
    emerald: "#55ad9d",
    accent: "#a04a5c",
    medallion: "#10294a",
    medallionAlt: "#0c203a"
  }
};

/** Deterministic PRNG (mulberry32) for atmosphere dust and other ambient scatter. */
export function createSeededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildEnvironment(
  THREE: typeof ThreeNS,
  direction: ArtDirection,
  quality: EffectiveQuality,
  labels: Record<string, string>,
  glowTexture: ThreeNS.Texture,
  _nodes: AtlasNode[]
): UniverseEnvironment {
  const group = new THREE.Group();
  group.name = `living-carpet-${direction}`;
  const animations: UniverseEnvironment["animations"] = [];
  const palette = PALETTES[direction];
  const micro = new THREE.Group();
  micro.name = "environment-micro";
  const illumination = new THREE.Group();
  illumination.name = "environment-illumination";
  group.add(micro, illumination);

  const materials = createMaterials(THREE, palette, quality);

  addAtmosphere(THREE, group, palette, glowTexture, quality, animations);
  addInfiniteField(THREE, group, palette, materials);
  addWovenRelief(THREE, group, palette, materials);
  addRegionRings(THREE, group, palette, materials);
  addMedallionRelief(THREE, group, direction, palette, materials);
  addFieldRelief(THREE, group, direction, palette, materials);
  addMainBorder(THREE, group, direction, palette, materials);
  addMuqarnasCrown(THREE, illumination, direction, palette, materials, quality, animations);
  addMicroOrnament(THREE, micro, direction, palette, materials);
  addRegionLabels(THREE, group, labels, direction);
  addLighting(THREE, group, palette);

  return {
    group,
    floorY: () => CARPET_SURFACE,
    animations,
    camera: {
      position: [0, 72, 92],
      target: [0, 0, 1]
    },
    fogColor: new THREE.Color(palette.fog).getHex(),
    fogDensity: 0.00125,
    shadows: { enabled: false, mapSize: 0, extent: 0 },
    stats: { ornaments: direction === "tabriz" ? 96 : direction === "isfahan" ? 72 : 64, stitches: 88 },
    micro,
    illumination,
    skyColor: new THREE.Color(palette.skyHorizon).getHex()
  };
}

/* ------------------------------------------------------------------------- */
/* Materials                                                                  */
/* ------------------------------------------------------------------------- */

type CarpetMaterials = {
  field: ThreeNS.MeshBasicMaterial;
  outer: ThreeNS.MeshBasicMaterial;
  core: ThreeNS.MeshBasicMaterial;
  gold: ThreeNS.MeshStandardMaterial;
  ivory: ThreeNS.MeshStandardMaterial;
  turquoise: ThreeNS.MeshStandardMaterial;
  turquoiseGlow: ThreeNS.MeshBasicMaterial;
  silk: ThreeNS.MeshStandardMaterial;
  glaze: ThreeNS.MeshPhysicalMaterial;
  shadow: ThreeNS.MeshBasicMaterial;
  accent: ThreeNS.MeshStandardMaterial;
  branch: ThreeNS.MeshStandardMaterial;
};

function createMaterials(
  THREE: typeof ThreeNS,
  palette: Palette,
  quality: EffectiveQuality
): CarpetMaterials {
  // The painted field uses unlit colour texture layers (all relief, nodes and
  // threads above them are lit geometry). This keeps the large woven surface
  // calm and avoids paying a full PBR evaluation on every background pixel.
  const field = new THREE.MeshBasicMaterial({
    map: buildInnerFieldTexture(THREE, palette, quality),
    transparent: true,
    depthWrite: false
  });
  const outer = new THREE.MeshBasicMaterial({
    map: makeOuterFieldTexture(THREE, palette)
  });
  const core = new THREE.MeshBasicMaterial({
    map: buildCoreTexture(THREE, palette, quality),
    transparent: true,
    depthWrite: false
  });
  if (quality !== "low") {
    applyWeaveShader(field, 16.5, 0.85);
    applyWeaveShader(core, 20.5, 0.75);
  }

  const gold = new THREE.MeshStandardMaterial({
    color: palette.gold,
    roughness: 0.42,
    metalness: 0.58,
    emissive: new THREE.Color("#33250f"),
    emissiveIntensity: 0.2
  });
  const ivory = new THREE.MeshStandardMaterial({
    color: palette.ivory,
    roughness: 0.62,
    metalness: 0.1,
    emissive: new THREE.Color("#262113"),
    emissiveIntensity: 0.14
  });
  const branch = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.goldDark).lerp(new THREE.Color(palette.gold), 0.24),
    roughness: 0.58,
    metalness: 0.38,
    emissive: new THREE.Color("#161107"),
    emissiveIntensity: 0.1
  });
  const turquoise = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#0f5357"),
    emissive: new THREE.Color(palette.turquoise),
    emissiveIntensity: 1.02,
    roughness: 0.3,
    metalness: 0.28
  });
  const turquoiseGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.turquoiseLight),
    transparent: true,
    opacity: 0.44,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  const silk = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.38,
    metalness: 0.42,
    emissive: new THREE.Color("#15253a"),
    emissiveIntensity: 0.42
  });
  const glaze = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.76,
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
    emissive: new THREE.Color("#0b242e"),
    emissiveIntensity: 0.3
  });
  const shadow = new THREE.MeshBasicMaterial({
    color: 0x01030a,
    transparent: true,
    opacity: 0.54,
    depthWrite: false
  });
  const accent = new THREE.MeshStandardMaterial({
    color: palette.accent,
    roughness: 0.46,
    metalness: 0.3,
    emissive: new THREE.Color("#1f0810"),
    emissiveIntensity: 0.32
  });

  return {
    field,
    outer,
    core,
    gold,
    ivory,
    turquoise,
    turquoiseGlow,
    silk,
    glaze,
    shadow,
    accent,
    branch
  };
}

function applyWeaveShader(material: ThreeNS.Material, scale: number, strength = 1): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWeaveScale = { value: scale };
    shader.uniforms.uWeaveStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vCarpetPos;"
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvCarpetPos = (modelMatrix * vec4(position, 1.0)).xz;"
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vCarpetPos;\nuniform float uWeaveScale;\nuniform float uWeaveStrength;"
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 weaveUv = vCarpetPos * uWeaveScale;
        float weaveW = max(fwidth(weaveUv.x), 1e-4);
        float weaveDetail = clamp(1.0 - weaveW * 0.85, 0.0, 1.0);
        float warp = sin(weaveUv.x) * 0.5 + 0.5;
        float weft = sin(weaveUv.y) * 0.5 + 0.5;
        // Plain weave: alternating cells expose warp or weft, with a narrow
        // groove where the two thread families cross beneath one another.
        float cell = step(0.0, sin(weaveUv.x * 0.5) * sin(weaveUv.y * 0.5));
        float thread = mix(warp, weft, cell);
        float ridge = smoothstep(0.16, 0.88, thread);
        float gap = smoothstep(0.0, 0.28, min(warp, weft));
        float sheen = (ridge - 0.5) * 0.36 - (1.0 - gap) * 0.2;
        diffuseColor.rgb *= 1.0 + sheen * weaveDetail * uWeaveStrength;
        // Silk warp catches a slightly warmer light than the weft.
        diffuseColor.rgb += vec3(0.04, 0.034, 0.02) * ridge * cell * weaveDetail * uWeaveStrength;`
      );
  };
  material.customProgramCacheKey = () => `rf-carpet-weave-${scale}-${strength}`;
}

/* ------------------------------------------------------------------------- */
/* Atmosphere                                                                 */
/* ------------------------------------------------------------------------- */

function addAtmosphere(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  palette: Palette,
  glowTexture: ThreeNS.Texture,
  quality: EffectiveQuality,
  animations: UniverseEnvironment["animations"]
) {
  const skyGeometry = new THREE.SphereGeometry(1450, 32, 20);
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(palette.skyTop) },
      uMid: { value: new THREE.Color(palette.skyMid) },
      uHorizon: { value: new THREE.Color(palette.skyHorizon) },
      uGlow: { value: new THREE.Color(palette.turquoiseLight) }
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      varying vec3 vDirection;
      void main() {
        float h = clamp(vDirection.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 base = mix(uHorizon, uMid, smoothstep(0.42, 0.62, h));
        base = mix(base, uTop, smoothstep(0.6, 0.95, h));
        float band = exp(-pow((h - 0.53) * 5.5, 2.0));
        base += uGlow * band * 0.075;
        gl_FragColor = vec4(base, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  group.add(sky);

  const nebulae: Array<[number, number, number, number, number]> = [
    [-260, 130, -420, 300, 0x2d5f9e],
    [310, 150, -480, 360, 0x4b4385],
    [60, -110, -380, 320, 0x1f6c7e]
  ];
  for (const [x, y, z, size, tint] of nebulae) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: tint,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false
      })
    );
    sprite.position.set(x, y, z);
    sprite.scale.set(size, size, 1);
    group.add(sprite);
  }

  const count = quality === "low" ? 300 : quality === "balanced" ? 430 : 560;
  const random = createSeededRandom(0x5eeda11 + count);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let index = 0; index < count; index += 1) {
    const radius = 220 + random() * 400;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    positions[index * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[index * 3 + 1] = Math.cos(phi) * radius * 0.55 + 44;
    positions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    const pick = index % 5;
    color.set(
      pick === 0 ? palette.turquoiseLight : pick === 1 ? palette.ivory : pick === 2 ? palette.amethyst : palette.turquoise
    );
    const strength = 0.42 + (index % 7) / 14;
    colors[index * 3] = color.r * strength;
    colors[index * 3 + 1] = color.g * strength;
    colors[index * 3 + 2] = color.b * strength;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const dust = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 2.4,
      map: glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
      toneMapped: false
    })
  );
  dust.frustumCulled = false;
  group.add(dust);
  animations.push((_time, delta) => {
    dust.rotation.y += delta * 0.006;
  });
}

/* ------------------------------------------------------------------------- */
/* Infinite woven field                                                       */
/* ------------------------------------------------------------------------- */

function addInfiniteField(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  palette: Palette,
  materials: CarpetMaterials
) {
  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(OUTER_RADIUS, 220),
    materials.outer
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.1;
  outer.renderOrder = -3;
  group.add(outer);

  const field = new THREE.Mesh(
    new THREE.CircleGeometry(DETAIL_RADIUS, 220),
    materials.field
  );
  field.rotation.x = -Math.PI / 2;
  field.position.y = 0;
  field.renderOrder = -2;
  group.add(field);

  const core = new THREE.Mesh(
    new THREE.CircleGeometry(CORE_RADIUS, 160),
    materials.core
  );
  core.rotation.x = -Math.PI / 2;
  core.position.y = 0.014;
  core.renderOrder = -1;
  group.add(core);
  void palette;
}

/**
 * Layer B — woven relief. Real, low-profile geometry above the painted pile:
 * radial warp threads across the field, concentric weft lines, and fine band
 * knots that catch the light as the camera orbits. All share two or three
 * instanced/material draws instead of per-thread meshes.
 */
function addWovenRelief(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  palette: Palette,
  materials: CarpetMaterials
) {
  const y = CARPET_SURFACE + 0.018;
  const warpCount = 48;
  const warpMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.ivory),
    transparent: true,
    opacity: 0.105,
    depthWrite: false
  });
  const warps = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.042, 0.042, 1, 4, 1),
    warpMaterial,
    warpCount
  );
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  for (let index = 0; index < warpCount; index += 1) {
    const angle = (index / warpCount) * Math.PI * 2;
    direction.set(Math.cos(angle), 0, Math.sin(angle));
    dummy.position.set(direction.x * 93, y, direction.z * 93);
    dummy.quaternion.setFromUnitVectors(up, direction);
    dummy.scale.set(1, 104, 1);
    dummy.updateMatrix();
    warps.setMatrixAt(index, dummy.matrix);
  }
  warps.instanceMatrix.needsUpdate = true;
  group.add(warps);

  const weftMaterial = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.ivory),
    transparent: true,
    opacity: 0.075,
    depthWrite: false
  });
  for (const radius of [45, 53, 62, 72, 83, 95, 108, 121, 134]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.032, 4, 180),
      weftMaterial
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    group.add(ring);
  }

  // Fine knots along the woven bands, one instanced draw for the whole field.
  const knotRings: Array<[number, number]> = [
    [12, 26],
    [21, 42],
    [30, 60],
    [40, 78],
    [52, 96],
    [64, 116],
    [78, 140]
  ];
  const totalKnots = knotRings.reduce((sum, [, count]) => sum + count, 0);
  const knotMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.58,
    metalness: 0.24,
    emissive: new THREE.Color("#191a16"),
    emissiveIntensity: 0.2
  });
  const knots = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.09, 0),
    knotMaterial,
    totalKnots
  );
  const color = new THREE.Color();
  let cursor = 0;
  knotRings.forEach(([radius, count], ringIndex) => {
    for (let index = 0; index < count; index += 1) {
      const angle =
        (index / count) * Math.PI * 2 +
        (ringIndex % 2 === 0 ? 0 : Math.PI / count);
      dummy.position.set(
        Math.cos(angle) * radius,
        CARPET_SURFACE + 0.075,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(0, -angle, Math.PI / 4);
      dummy.scale.set(0.8, 1.45, 0.8);
      dummy.updateMatrix();
      knots.setMatrixAt(cursor, dummy.matrix);
      color.set(
        ringIndex % 3 === 0
          ? palette.gold
          : ringIndex % 3 === 1
            ? palette.ivory
            : palette.turquoise
      );
      color.lerp(new THREE.Color(palette.fieldMid), 0.25);
      knots.setColorAt(cursor, color);
      cursor += 1;
    }
  });
  knots.instanceMatrix.needsUpdate = true;
  if (knots.instanceColor) knots.instanceColor.needsUpdate = true;
  group.add(knots);
  void materials;
}

function makeOuterFieldTexture(THREE: typeof ThreeNS, palette: Palette): ThreeNS.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    const toPx = (world: number) => (world / OUTER_RADIUS) * c;
    const bg = ctx.createRadialGradient(c, c, 0, c, c, c);
    bg.addColorStop(0, palette.fieldDeep);
    bg.addColorStop(0.16, palette.fieldOuter);
    bg.addColorStop(0.36, palette.fieldDeep);
    bg.addColorStop(0.62, palette.skyHorizon);
    bg.addColorStop(1, palette.skyHorizon);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Broad garden plots / tonal regions so the horizon is composed rather
    // than a repeated tiled pattern.
    const plots: Array<[number, number, string, number]> = [
      [150, 254, palette.royal, 0.1],
      [254, 420, palette.indigo, 0.12],
      [420, 690, palette.royal, 0.055]
    ];
    for (const [inner, outer, color, alpha] of plots) {
      ctx.beginPath();
      ctx.arc(c, c, toPx(outer), 0, Math.PI * 2);
      ctx.arc(c, c, toPx(inner), 0, Math.PI * 2, true);
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Broad concentric garden bands continue the woven world to the horizon.
    const bandRadii = [150, 196, 246, 304, 380, 476, 600, 760, 960, 1220];
    bandRadii.forEach((radius, index) => {
      const px = toPx(radius);
      ctx.beginPath();
      ctx.arc(c, c, px, 0, Math.PI * 2);
      ctx.strokeStyle = index % 2 === 0 ? palette.gold : palette.turquoise;
      ctx.globalAlpha = index < 3 ? 0.2 : Math.max(0.03, 0.16 - index * 0.016);
      ctx.lineWidth = index < 3 ? 1.9 : 1.2;
      ctx.stroke();
      if (index < 6) {
        ctx.beginPath();
        ctx.arc(c, c, px - (index % 2 === 0 ? 4 : -4), 0, Math.PI * 2);
        ctx.strokeStyle = palette.ivory;
        ctx.globalAlpha = Math.max(0.03, 0.12 - index * 0.016);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });

    // Bakhtiari garden spokes and Qashqai geometric medallions continue the
    // same regional rhythm, never a repeating tile.
    const spokeCount = 12;
    for (let spoke = 0; spoke < spokeCount; spoke += 1) {
      const angle = (spoke / spokeCount) * Math.PI * 2 + Math.PI / 12;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(angle);
      ctx.strokeStyle = palette.gold;
      ctx.globalAlpha = 0.11;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(toPx(146), 0);
      ctx.lineTo(toPx(900), 0);
      ctx.stroke();
      ctx.strokeStyle = palette.turquoise;
      ctx.globalAlpha = 0.05;
      ctx.beginPath();
      ctx.moveTo(toPx(146), 4);
      ctx.lineTo(toPx(760), 4);
      ctx.stroke();
      ctx.restore();
    }

    const motifRadii = [220, 290, 390, 520, 700];
    motifRadii.forEach((radius, ringIndex) => {
      const motifCount = ringIndex < 2 ? 12 : 18;
      for (let index = 0; index < motifCount; index += 1) {
        const angle = (index / motifCount) * Math.PI * 2 + ringIndex * 0.13;
        const x = c + Math.cos(angle) * toPx(radius);
        const y = c + Math.sin(angle) * toPx(radius);
        const r = Math.max(2.2, toPx(radius) * (ringIndex < 2 ? 0.055 : 0.045));
        const alpha = Math.max(0.045, 0.2 - ringIndex * 0.032);
        if (ringIndex % 2 === 0) {
          drawStar(
            ctx,
            x,
            y,
            8,
            r,
            r * 0.42,
            Math.PI / 8,
            "rgba(0,0,0,0)",
            index % 3 === 0 ? palette.turquoise : palette.gold,
            1.5,
            alpha
          );
        } else {
          drawDiamond(
            ctx,
            x,
            y,
            r,
            "rgba(0,0,0,0)",
            index % 2 === 0 ? palette.ivory : palette.gold,
            1.4,
            alpha
          );
          drawDiamond(
            ctx,
            x,
            y,
            r * 0.46,
            "rgba(0,0,0,0)",
            index % 3 === 0 ? palette.turquoise : palette.accent,
            1.2,
            alpha
          );
        }
      }
    });

    // Sparse garden cypresses in the outer plots; intentional regional rhythm.
    const cypressRings: Array<[number, number]> = [
      [186, 12],
      [286, 16],
      [418, 18]
    ];
    cypressRings.forEach(([radius, count], ringIndex) => {
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 + ringIndex * 0.22;
        ctx.save();
        ctx.translate(
          c + Math.cos(angle) * toPx(radius),
          c + Math.sin(angle) * toPx(radius)
        );
        ctx.rotate(angle);
        drawCypress(
          ctx,
          toPx(radius * 0.03),
          index % 3 === 0 ? palette.turquoise : palette.gold,
          palette.medallionAlt,
          Math.max(0.1, 0.24 - ringIndex * 0.045)
        );
        ctx.restore();
      }
    });

    // Soft horizon veil so the outer field dissolves into the sky.
    const veil = ctx.createRadialGradient(c, c, c * 0.36, c, c, c);
    veil.addColorStop(0, "rgba(14,38,70,0)");
    veil.addColorStop(0.62, "rgba(14,38,70,0.16)");
    veil.addColorStop(1, "rgba(24,59,102,0.92)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function buildInnerFieldTexture(
  THREE: typeof ThreeNS,
  palette: Palette,
  quality: EffectiveQuality
): ThreeNS.CanvasTexture {
  const size = quality === "high" ? 2048 : quality === "balanced" ? 1536 : 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    const toPx = (world: number) => (world / DETAIL_RADIUS) * c;

    const bg = ctx.createRadialGradient(c, c, 0, c, c, c);
    bg.addColorStop(0, palette.fieldCenter);
    bg.addColorStop(0.26, palette.fieldMid);
    bg.addColorStop(0.62, palette.fieldMid);
    bg.addColorStop(0.86, palette.fieldOuter);
    bg.addColorStop(1, palette.fieldDeep);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Broad tonal garden plots (Bakhtiari structure, no hard tiles).
    ctx.save();
    for (let sector = 0; sector < 12; sector += 1) {
      const start = (sector / 12) * Math.PI * 2 + Math.PI / 12;
      const end = ((sector + 1) / 12) * Math.PI * 2 + Math.PI / 12;
      if (sector % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(c + Math.cos(start) * toPx(54), c + Math.sin(start) * toPx(54));
        ctx.arc(c, c, toPx(142), start, end);
        ctx.arc(c, c, toPx(54), end, start, true);
        ctx.closePath();
        ctx.fillStyle = sector % 4 === 0 ? palette.royal : palette.lapis;
        ctx.globalAlpha = 0.13;
        ctx.fill();
      }
    }
    ctx.restore();

    // Fine radial woven warp under the ornament.
    ctx.save();
    ctx.translate(c, c);
    ctx.strokeStyle = palette.ivory;
    ctx.globalAlpha = 0.045;
    ctx.lineWidth = 1;
    for (let index = 0; index < 144; index += 1) {
      const angle = (index / 144) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * toPx(8), Math.sin(angle) * toPx(8));
      ctx.lineTo(Math.cos(angle) * c, Math.sin(angle) * c);
      ctx.stroke();
    }
    ctx.restore();

    // Continuous floral field: 16 spiral eslimi vines with Khataei florets.
    drawFloralField(ctx, palette, c, toPx);

    // Outer Qashqai geometric belt (world radius 96..146).
    drawGeometricBelt(ctx, palette, c, toPx, 94, 142);

    // Main border framing the active research field: dark glazed band,
    // guard stripes, repeating eight-point cartouches and diamond studs.
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, toPx(66.4), 0, Math.PI * 2);
    ctx.arc(c, c, toPx(54.2), 0, Math.PI * 2, true);
    ctx.fillStyle = palette.medallionAlt;
    ctx.globalAlpha = 0.62;
    ctx.fill();
    ctx.globalAlpha = 1;
    const borderLines: Array<[number, string, number, number]> = [
      [53.8, palette.gold, 0.72, 2.2],
      [55.0, palette.turquoise, 0.58, 1.2],
      [65.4, palette.ivory, 0.44, 1.1],
      [66.8, palette.gold, 0.74, 2.4]
    ];
    for (const [radius, color, alpha, width] of borderLines) {
      ctx.beginPath();
      ctx.arc(c, c, toPx(radius), 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(1.2, toPx(width * 0.32));
      ctx.stroke();
    }
    const cartoucheCount = 24;
    for (let index = 0; index < cartoucheCount; index += 1) {
      const angle = (index / cartoucheCount) * Math.PI * 2;
      const cx = c + Math.cos(angle) * toPx(60.2);
      const cy = c + Math.sin(angle) * toPx(60.2);
      const radius = toPx(index % 2 === 0 ? 3.1 : 2.65);
      const fill =
        index % 4 === 0
          ? palette.turquoise
          : index % 4 === 1
            ? palette.royal
            : index % 4 === 2
              ? palette.gold
              : palette.lapis;
      drawStar(
        ctx,
        cx,
        cy,
        8,
        radius,
        radius * 0.62,
        Math.PI / 8,
        fill,
        index % 2 === 0 ? palette.gold : palette.ivory,
        Math.max(1.1, toPx(0.24)),
        0.84
      );
      drawDiamond(
        ctx,
        cx,
        cy,
        radius * 0.42,
        palette.medallionAlt,
        palette.ivory,
        Math.max(0.9, toPx(0.16)),
        0.88
      );
      drawFloret(ctx, cx, cy, toPx(0.82), palette.ivory, palette.gold, 0.9);
    }
    for (const [radius, count] of [
      [57.1, 48],
      [63.3, 48]
    ] as const) {
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 + Math.PI / count;
        drawDiamond(
          ctx,
          c + Math.cos(angle) * toPx(radius),
          c + Math.sin(angle) * toPx(radius),
          toPx(0.72),
          index % 2 === 0 ? palette.turquoise : palette.gold,
          palette.medallionAlt,
          0,
          0.86
        );
      }
    }
    ctx.restore();

    // Ornamental bands aligned with canonical Journey regions.
    const regionBands: Array<[number, string, number]> = [
      [8.8, palette.gold, 0.34],
      [12, palette.turquoise, 0.34],
      [21, palette.ivory, 0.28],
      [30, palette.gold, 0.3],
      [40, palette.turquoise, 0.26],
      [52, palette.gold, 0.26],
      [69, palette.ivory, 0.2],
      [88, palette.gold, 0.22]
    ];
    for (const [radius, color, alpha] of regionBands) {
      ctx.beginPath();
      ctx.arc(c, c, toPx(radius), 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(1.5, size * 0.0016);
      ctx.stroke();
      // Delicate repeating motifs along each band.
      const count = Math.round(radius * 1.35);
      for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2;
        const x = c + Math.cos(angle) * toPx(radius);
        const y = c + Math.sin(angle) * toPx(radius);
        const r = Math.max(1.5, size * 0.0024);
        ctx.globalAlpha = alpha * 0.92;
        drawDiamond(ctx, x, y, r, "rgba(0,0,0,0)", color, 1, alpha * 0.9);
      }
    }
    ctx.globalAlpha = 1;

    // Soft edge fade into the outer infinite field.
    ctx.globalCompositeOperation = "destination-in";
    const fade = ctx.createRadialGradient(c, c, 0, c, c, c);
    fade.addColorStop(0, "rgba(0,0,0,1)");
    fade.addColorStop(0.88, "rgba(0,0,0,1)");
    fade.addColorStop(0.965, "rgba(0,0,0,0.6)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function drawFloralField(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  c: number,
  toPx: (world: number) => number
) {
  ctx.save();
  ctx.translate(c, c);
  const vineCount = 16;
  for (let index = 0; index < vineCount; index += 1) {
    const baseAngle = (index / vineCount) * Math.PI * 2;
    const direction = index % 2 === 0 ? 1 : -1;
    ctx.save();
    ctx.rotate(baseAngle);
    ctx.strokeStyle = index % 2 === 0 ? palette.gold : palette.ivory;
    ctx.globalAlpha = index % 2 === 0 ? 0.38 : 0.3;
    ctx.lineWidth = Math.max(1.3, toPx(0.13));
    ctx.beginPath();
    const steps = 42;
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const radius = 34 + t * 108;
      const angle = direction * (t * 1.2 + Math.sin(t * Math.PI * 2) * 0.06);
      const x = Math.cos(angle) * toPx(radius);
      const y = Math.sin(angle) * toPx(radius);
      if (step === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Eslimi leaves and Khataei florets along the vine.
    for (let leaf = 0; leaf < 6; leaf += 1) {
      const t = 0.16 + leaf * 0.145;
      const radius = 34 + t * 108;
      const angle = direction * (t * 1.2 + Math.sin(t * Math.PI * 2) * 0.06);
      const flutter = direction * 0.22;
      const x = Math.cos(angle) * toPx(radius);
      const y = Math.sin(angle) * toPx(radius);
      const leafSize = toPx(leaf % 2 === 0 ? 3.2 : 2.35);
      drawPetal(
        ctx,
        x + Math.cos(angle + flutter) * leafSize * 0.7,
        y + Math.sin(angle + flutter) * leafSize * 0.7,
        leafSize * 1.15,
        leafSize * 0.42,
        angle + flutter,
        leaf % 3 === 0 ? palette.turquoise : palette.medallionAlt,
        leaf % 3 === 0 ? palette.ivory : palette.gold,
        index < 8 ? 0.58 : 0.44
      );
      if (leaf % 2 === 0) {
        const floretAngle = angle - direction * 0.34;
        const fx = Math.cos(floretAngle) * toPx(radius + 3.8);
        const fy = Math.sin(floretAngle) * toPx(radius + 3.8);
        drawFloret(
          ctx,
          fx,
          fy,
          toPx(leaf === 2 ? 2.9 : 2.2),
          leaf === 2 ? palette.ivory : palette.gold,
          leaf === 2 ? palette.gold : palette.turquoise,
          index < 8 ? 0.58 : 0.44
        );
      }
    }
    ctx.restore();
  }

  // Bakhtiari garden cypresses in the outer field, mirrored in pairs.
  for (let index = 0; index < 16; index += 1) {
    const angle = (index / 16) * Math.PI * 2 + Math.PI / 16;
    const radius = index % 2 === 0 ? 61 : 75;
    ctx.save();
    ctx.translate(
      Math.cos(angle) * toPx(radius),
      Math.sin(angle) * toPx(radius)
    );
    ctx.rotate(angle);
    drawCypress(
      ctx,
      toPx(index % 2 === 0 ? 5.0 : 3.8),
      index % 3 === 0 ? palette.turquoise : palette.gold,
      palette.medallionAlt,
      0.42
    );
    ctx.restore();
  }
  ctx.restore();
}

function drawCypress(
  ctx: CanvasRenderingContext2D,
  size: number,
  fill: string,
  stroke: string,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.moveTo(0, -size * 1.15);
  ctx.bezierCurveTo(size * 0.52, -size * 0.55, size * 0.48, size * 0.35, 0, size * 0.88);
  ctx.bezierCurveTo(-size * 0.48, size * 0.35, -size * 0.52, -size * 0.55, 0, -size * 1.15);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, size * 0.08);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.7);
  ctx.lineTo(0, size * 0.72);
  ctx.strokeStyle = "#e9dfc3";
  ctx.globalAlpha *= 0.6;
  ctx.stroke();
  ctx.restore();
}


function drawGeometricBelt(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  c: number,
  toPx: (world: number) => number,
  innerWorld: number,
  outerWorld: number
) {
  ctx.save();
  // Bold dark band with interlocking diamonds and stepping-star borders.
  ctx.beginPath();
  ctx.arc(c, c, toPx(outerWorld), 0, Math.PI * 2);
  ctx.arc(c, c, toPx(innerWorld), 0, Math.PI * 2, true);
  ctx.fillStyle = palette.fieldDeep;
  ctx.globalAlpha = 0.72;
  ctx.fill();
  ctx.globalAlpha = 1;

  const midRadius = (innerWorld + outerWorld) / 2;
  const rows = 3;
  for (let row = 0; row < rows; row += 1) {
    const radius = innerWorld + ((row + 0.5) / rows) * (outerWorld - innerWorld);
    const count = Math.round((radius * Math.PI * 2) / 8.2);
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 + (row % 2) * 0.08;
      const x = c + Math.cos(angle) * toPx(radius);
      const y = c + Math.sin(angle) * toPx(radius);
      const r = toPx(3.2 - row * 0.25);
      const fill =
        row === 1
          ? index % 3 === 0
            ? palette.accent
            : palette.royal
          : index % 2 === 0
            ? palette.lapis
            : palette.medallionAlt;
      drawDiamond(
        ctx,
        x,
        y,
        r,
        fill,
        index % 4 === 0 ? palette.ivory : palette.gold,
        1.8,
        0.94
      );
      drawDiamond(ctx, x, y, r * 0.42, row === 1 ? palette.turquoise : palette.ivory, palette.ivory, 0, 0.9);
    }
  }

  // Outer stepping-star border (Qashqai character).
  for (let index = 0; index < 64; index += 1) {
    const angle = (index / 64) * Math.PI * 2;
    const inner = innerWorld - 2.2;
    const outer = outerWorld + 2.4;
    const x1 = c + Math.cos(angle) * toPx(inner);
    const y1 = c + Math.sin(angle) * toPx(inner);
    const x2 = c + Math.cos(angle + 0.055) * toPx(outer);
    const y2 = c + Math.sin(angle + 0.055) * toPx(outer);
    ctx.strokeStyle = index % 2 === 0 ? palette.turquoise : palette.gold;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = Math.max(2, toPx(0.6));
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  for (const radius of [innerWorld, midRadius, outerWorld]) {
    ctx.beginPath();
    ctx.arc(c, c, toPx(radius), 0, Math.PI * 2);
    ctx.strokeStyle = palette.gold;
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = Math.max(2, toPx(0.55));
    ctx.stroke();
  }
  ctx.restore();
}

function buildCoreTexture(
  THREE: typeof ThreeNS,
  palette: Palette,
  quality: EffectiveQuality
): ThreeNS.CanvasTexture {
  const size = quality === "low" ? 768 : 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    // Design coordinates use a 43-unit court medallion mapped into the 34-unit
    // core so the research rings at 30 and 40 sit on and beyond its rim.
    const toPx = (world: number) => (world / 43) * c;

    const ground = ctx.createRadialGradient(c, c, 0, c, c, c);
    ground.addColorStop(0, palette.medallionAlt);
    ground.addColorStop(0.55, palette.medallion);
    ground.addColorStop(0.9, palette.fieldOuter);
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, size, size);

    // Dense Tabriz/Kashan court medallion drawn with crisp ornamental layers.
    drawScallop(ctx, c, c, toPx(39), 32, palette.medallion, palette.gold, Math.max(2, toPx(0.42)));
    drawStar(
      ctx,
      c,
      c,
      16,
      toPx(35.2),
      toPx(22.4),
      Math.PI / 16,
      palette.medallionAlt,
      palette.gold,
      Math.max(2, toPx(0.34)),
      0.96
    );
    drawStar(
      ctx,
      c,
      c,
      16,
      toPx(29.4),
      toPx(19.2),
      Math.PI / 16,
      palette.medallion,
      palette.ivory,
      Math.max(1.6, toPx(0.22)),
      0.88
    );

    // Outer petal orbit and inner rosette.
    for (let index = 0; index < 24; index += 1) {
      const angle = (index / 24) * Math.PI * 2 + Math.PI / 24;
      drawPetal(
        ctx,
        c + Math.cos(angle) * toPx(35.8),
        c + Math.sin(angle) * toPx(35.8),
        toPx(3.0),
        toPx(1.35),
        angle,
        index % 4 === 0 ? palette.turquoise : palette.medallionAlt,
        index % 4 === 0 ? palette.ivory : palette.gold,
        0.82
      );
    }
    drawRosette(ctx, c, c, toPx(22.6), 24, palette.medallionAlt, palette.gold, toPx(15.2), palette.medallionAlt);
    drawStar(
      ctx,
      c,
      c,
      8,
      toPx(13.6),
      toPx(6.2),
      Math.PI / 8,
      palette.medallionAlt,
      palette.gold,
      Math.max(1.5, toPx(0.2)),
      0.94
    );
    drawStar(
      ctx,
      c,
      c,
      8,
      toPx(9.8),
      toPx(4.8),
      Math.PI / 8,
      palette.medallion,
      palette.turquoise,
      Math.max(1.2, toPx(0.18)),
      0.9
    );
    drawFloret(ctx, c, c, toPx(4.0), palette.medallionAlt, palette.gold, 1);

    // Arabesque ring that ties the medallion into the floral field.
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * Math.PI * 2 + Math.PI / 8;
      drawStar(
        ctx,
        c + Math.cos(angle) * toPx(40.8),
        c + Math.sin(angle) * toPx(40.8),
        8,
        toPx(2.5),
        toPx(0.9),
        angle,
        palette.turquoise,
        palette.gold,
        Math.max(1, toPx(0.16)),
        0.88
      );
      drawPetal(
        ctx,
        c + Math.cos(angle - 0.22) * toPx(32.8),
        c + Math.sin(angle - 0.22) * toPx(32.8),
        toPx(3.8),
        toPx(1.15),
        angle - 0.22,
        palette.ivory,
        palette.gold,
        0.66
      );
    }
    // Lark / lachak anchors at the four diagonals.
    for (const angle of [Math.PI / 4, (Math.PI * 3) / 4, (Math.PI * 5) / 4, (Math.PI * 7) / 4]) {
      drawLachakAnchor(ctx, c + Math.cos(angle) * toPx(36), c + Math.sin(angle) * toPx(36), toPx(5.4), angle, palette);
    }

    ctx.globalCompositeOperation = "destination-in";
    const fade = ctx.createRadialGradient(c, c, 0, c, c, c);
    fade.addColorStop(0, "rgba(0,0,0,1)");
    fade.addColorStop(0.86, "rgba(0,0,0,1)");
    fade.addColorStop(0.96, "rgba(0,0,0,0.72)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = "source-over";
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

/* ------------------------------------------------------------------------- */
/* Raised woven relief                                                        */
/* ------------------------------------------------------------------------- */

function addRegionRings(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  palette: Palette,
  materials: CarpetMaterials
) {
  MAJOR_RINGS.forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, index === 0 ? 0.05 : 0.038, 6, 160),
      index === 0 ? materials.turquoiseGlow : materials.ivory
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = CARPET_SURFACE + 0.04;
    ring.renderOrder = 1;
    group.add(ring);

    // Eight small knot-markers make each region ring read as woven structure.
    const markerCount = 8;
    const markerGeometry = new THREE.OctahedronGeometry(0.18, 0);
    const markers = new THREE.InstancedMesh(
      markerGeometry,
      index === 0 ? materials.turquoise : materials.gold,
      markerCount
    );
    const dummy = new THREE.Object3D();
    for (let marker = 0; marker < markerCount; marker += 1) {
      const angle = (marker / markerCount) * Math.PI * 2 + index * 0.31;
      dummy.position.set(Math.cos(angle) * radius, CARPET_SURFACE + 0.14, Math.sin(angle) * radius);
      dummy.rotation.set(0, angle, Math.PI / 4);
      dummy.scale.set(1, 1.5, 1);
      dummy.updateMatrix();
      markers.setMatrixAt(marker, dummy.matrix);
    }
    markers.instanceMatrix.needsUpdate = true;
    group.add(markers);
  });
  void palette;
}

function addMedallionRelief(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials
) {
  const directionScale = direction === "isfahan" ? 0.86 : direction === "kashan" ? 0.95 : 1;
  const scale = 0.78 * directionScale;
  const y = CARPET_SURFACE + 0.06;
  const rings: Array<[number, number, ThreeNS.Material]> = [
    [39 * scale, 0.19, materials.gold],
    [32.5 * scale, 0.11, materials.ivory],
    [25 * scale, 0.15, materials.gold],
    [16.2 * scale, 0.12, materials.turquoise],
    [8.8 * scale, 0.1, materials.gold]
  ];
  if (direction === "isfahan") rings.splice(2, 0, [29 * scale, 0.06, materials.gold]);
  rings.forEach(([radius, tube, material], index) => {
    const shadowRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.12, tube + 0.09, 6, 144),
      materials.shadow
    );
    shadowRing.rotation.x = Math.PI / 2;
    shadowRing.position.y = y - 0.025;
    shadowRing.renderOrder = 2;
    group.add(shadowRing);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 8, 160),
      material
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y + 0.04 + (rings.length - index) * 0.018;
    group.add(ring);
  });

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  // Interlocking geometric star bands: true raised relief that lets the
  // twelvefold/fourfold court grammar catch the directional light.
  const starBands: Array<[number, number, number, number, number, ThreeNS.Material]> = [
    [12, 40.0, 39.0, 38.5, 0.04, materials.gold],
    [8, 33.8, 32.8, 32.3, 0.045, materials.ivory],
    [16, 26.0, 25.1, 24.7, 0.042, materials.gold],
    [8, 16.9, 16.1, 15.7, 0.042, materials.turquoise]
  ];
  for (const [points, outer, inner, hole, depth, material] of starBands) {
    const factor = directionScale * 0.78;
    const geometry = extrudeFlatShape(
      THREE,
      starBandShape(THREE, points, outer * factor, inner * factor, hole * factor),
      depth
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = CARPET_SURFACE + 0.085;
    group.add(mesh);
  }

  // Four raised Lachak palmette anchors at the medallion diagonals.
  const lachakGeometry = extrudeFlatShape(THREE, lachakShape(THREE), 0.07);
  const lachakMaterial = materials.silk.clone();
  lachakMaterial.color.set(0xffffff);
  const lachaks = new THREE.InstancedMesh(lachakGeometry, lachakMaterial, 4);
  const lachakAngles = [Math.PI / 4, (Math.PI * 3) / 4, (Math.PI * 5) / 4, (Math.PI * 7) / 4];
  lachakAngles.forEach((angle, index) => {
    const radius = 36 * scale;
    dummy.position.set(
      Math.cos(angle) * radius,
      CARPET_SURFACE + 0.12,
      Math.sin(angle) * radius
    );
    dummy.rotation.set(0, angle - Math.PI / 2, 0);
    dummy.scale.setScalar(direction === "isfahan" ? 1.15 : direction === "kashan" ? 1.35 : 1.25);
    dummy.updateMatrix();
    lachaks.setMatrixAt(index, dummy.matrix);
    color.set(index % 2 === 0 ? palette.gold : palette.turquoise);
    lachaks.setColorAt(index, color);
  });
  lachaks.instanceMatrix.needsUpdate = true;
  if (lachaks.instanceColor) lachaks.instanceColor.needsUpdate = true;
  group.add(lachaks);

  // Three rings of sculpted petals: court rosette, inner lotus, outer orbit.
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const spin = new THREE.Quaternion();
  const petalShape = crownPetalShape(THREE);
  const placePetalRing = (
    count: number,
    radius: number,
    scaleX: number,
    scaleY: number,
    yOffset: number,
    colors: string[],
    phase: number
  ) => {
    const material = materials.silk.clone();
    material.color.set(0xffffff);
    const mesh = new THREE.InstancedMesh(
      new THREE.ShapeGeometry(petalShape),
      material,
      count
    );
    const color = new THREE.Color();
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 + phase;
      dummy.position.set(
        Math.cos(angle) * radius,
        y + yOffset,
        Math.sin(angle) * radius
      );
      spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
      dummy.quaternion.copy(spin).multiply(flat);
      dummy.scale.set(scaleX, scaleY, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      color.set(colors[index % colors.length] ?? palette.gold);
      mesh.setColorAt(index, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  const outerCount = direction === "isfahan" ? 16 : 24;
  placePetalRing(
    outerCount,
    44.2 * scale,
    0.34,
    0.25,
    0.1,
    [palette.gold, palette.medallionAlt, palette.turquoise, palette.medallionAlt],
    Math.PI / outerCount
  );
  placePetalRing(
    direction === "kashan" ? 16 : 24,
    26.4 * scale,
    0.48,
    0.32,
    0.22,
    [palette.turquoise, palette.medallionAlt, palette.gold, palette.medallionAlt],
    Math.PI / 24
  );
  placePetalRing(
    direction === "isfahan" ? 12 : 16,
    9.5 * scale,
    0.3,
    0.2,
    0.32,
    [palette.turquoise, palette.ivory],
    Math.PI / 16
  );
  void palette;
}

function addFieldRelief(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials
) {
  // Curved eslimi branches spiral outward through the field.
  const branchCurves: Array<Array<[number, number, number]>> = [
    [
      [25, 0.46, 0],
      [40, 0.8, 7],
      [56, 0.68, 16],
      [78, 0.58, 22],
      [100, 0.5, 39]
    ],
    [
      [25, 0.46, 0],
      [40, 0.8, -7],
      [56, 0.68, -16],
      [78, 0.58, -22],
      [100, 0.5, -39]
    ]
  ];
  const branchGeometryList = branchCurves.map((points) => {
    const curve = new THREE.CatmullRomCurve3(
      points.map(([x, y, z]) => new THREE.Vector3(x, y, z))
    );
    return new THREE.TubeGeometry(curve, 48, 0.085, 5, false);
  });
  const branchCount = direction === "kashan" ? 8 : 10;
  branchGeometryList.forEach((geometry, curveIndex) => {
    const branches = new THREE.InstancedMesh(
      geometry,
      materials.branch,
      branchCount
    );
    const dummy = new THREE.Object3D();
    for (let index = 0; index < branchCount; index += 1) {
      const angle = (index / branchCount) * Math.PI * 2 + (curveIndex === 0 ? 0 : Math.PI / branchCount);
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.setScalar(curveIndex === 0 ? 1 : 0.9);
      dummy.updateMatrix();
      branches.setMatrixAt(index, dummy.matrix);
    }
    branches.instanceMatrix.needsUpdate = true;
    group.add(branches);
  });

  // Khataei blossoms raised along the branches (instanced petals, two rings).
  const petalShape = petalGeometryShape(THREE);
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const spin = new THREE.Quaternion();
  const dummy = new THREE.Object3D();
  const floretPositions: Array<[number, number, number, string]> = [];
  const floretCount = branchCount * 2;
  for (let index = 0; index < floretCount; index += 1) {
    const angle = (index / floretCount) * Math.PI * 2 + 0.16;
    const radius = index % 2 === 0 ? 55 : 78;
    floretPositions.push([
      Math.cos(angle) * radius,
      0.78 + (index % 2) * 0.08,
      Math.sin(angle) * radius,
      index % 3 === 0 ? palette.turquoise : index % 2 === 0 ? palette.ivory : palette.gold
    ]);
  }
  const floretMaterial = materials.silk.clone();
  const florets = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(petalShape),
    floretMaterial,
    floretPositions.length * 6
  );
  const color = new THREE.Color();
  let instance = 0;
  for (const [cx, cy, cz, tint] of floretPositions) {
    for (let petal = 0; petal < 6; petal += 1) {
      const angle = (petal / 6) * Math.PI * 2;
      dummy.position.set(
        cx + Math.cos(angle) * 0.5,
        cy,
        cz + Math.sin(angle) * 0.5
      );
      spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
      dummy.quaternion.copy(spin).multiply(flat);
      dummy.scale.set(0.23, 0.21, 1);
      dummy.updateMatrix();
      florets.setMatrixAt(instance, dummy.matrix);
      color.set(petal % 3 === 0 ? palette.goldDark : tint);
      florets.setColorAt(instance, color);
      instance += 1;
    }
  }
  florets.instanceMatrix.needsUpdate = true;
  if (florets.instanceColor) florets.instanceColor.needsUpdate = true;
  group.add(florets);

  // Boteh (paisley) motifs raised in the outer field, alternating direction.
  const botehCount = direction === "isfahan" ? 8 : 12;
  const botehGeometry = extrudeFlatShape(THREE, botehShape(THREE), 0.07);
  const botehMaterial = materials.silk.clone();
  botehMaterial.color.set(0xffffff);
  const botehs = new THREE.InstancedMesh(botehGeometry, botehMaterial, botehCount);
  const botehInlayMaterial = materials.silk.clone();
  botehInlayMaterial.color.set(0xffffff);
  const botehInlays = new THREE.InstancedMesh(
    botehGeometry,
    botehInlayMaterial,
    botehCount
  );
  const botehGems = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.12, 0),
    materials.gold,
    botehCount
  );
  const botehColor = new THREE.Color();
  const inlayColor = new THREE.Color();
  for (let index = 0; index < botehCount; index += 1) {
    const angle = (index / botehCount) * Math.PI * 2 + Math.PI / botehCount;
    const radius = index % 2 === 0 ? 62 : 80;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const rotation = angle - Math.PI / 2 + (index % 2 === 0 ? 0.12 : -0.12);
    const scale = index % 2 === 0 ? 0.82 : 0.98;
    dummy.position.set(x, CARPET_SURFACE + 0.1, z);
    dummy.rotation.set(0, rotation, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    botehs.setMatrixAt(index, dummy.matrix);
    const outer =
      index % 4 === 0
        ? palette.turquoise
        : index % 4 === 1
          ? palette.gold
          : index % 4 === 2
            ? palette.ivory
            : palette.emerald;
    botehColor.set(outer).lerp(new THREE.Color(palette.fieldMid), 0.22);
    botehs.setColorAt(index, botehColor);

    // Two-tone enamel inlay: a smaller contrasting boteh nested inside the
    // outer relief, so the motif reads as crafted inlay rather than a flat leaf.
    dummy.position.set(x, CARPET_SURFACE + 0.17, z);
    dummy.rotation.set(0, rotation, 0);
    dummy.scale.setScalar(scale * 0.54);
    dummy.updateMatrix();
    botehInlays.setMatrixAt(index, dummy.matrix);
    inlayColor
      .set(
        index % 4 === 0
          ? palette.ivory
          : index % 4 === 1
            ? palette.turquoise
            : index % 4 === 2
              ? palette.gold
              : palette.medallionAlt
      )
      .lerp(new THREE.Color(palette.fieldMid), 0.12);
    botehInlays.setColorAt(index, inlayColor);

    dummy.position.set(x, CARPET_SURFACE + 0.23, z);
    dummy.rotation.set(0, rotation, Math.PI / 4);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    botehGems.setMatrixAt(index, dummy.matrix);
  }
  botehs.instanceMatrix.needsUpdate = true;
  if (botehs.instanceColor) botehs.instanceColor.needsUpdate = true;
  botehInlays.instanceMatrix.needsUpdate = true;
  if (botehInlays.instanceColor) botehInlays.instanceColor.needsUpdate = true;
  botehGems.instanceMatrix.needsUpdate = true;
  group.add(botehs, botehInlays, botehGems);

  // Bakhtiari garden hedge lines beyond the researcher rings.
  const hedgeAngles = direction === "isfahan" ? 12 : 8;
  const hedges = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.11, 0.16, 92),
    materials.gold,
    hedgeAngles
  );
  for (let index = 0; index < hedgeAngles; index += 1) {
    const angle = (index / hedgeAngles) * Math.PI * 2 + Math.PI / hedgeAngles;
    dummy.position.set(Math.sin(angle) * 97, CARPET_SURFACE + 0.08, Math.cos(angle) * 97);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    hedges.setMatrixAt(index, dummy.matrix);
  }
  hedges.instanceMatrix.needsUpdate = true;
  group.add(hedges);

  // Two raised outer belts that catch light as the camera moves.
  const beltRadii: Array<[number, ThreeNS.Material]> = [
    [118, materials.gold],
    [132, materials.turquoise],
    [143, materials.ivory]
  ];
  for (const [radius, material] of beltRadii) {
    const belt = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.09, 6, 180),
      material
    );
    belt.rotation.x = Math.PI / 2;
    belt.position.y = CARPET_SURFACE + 0.02;
    group.add(belt);
  }
  void palette;
}

function addMainBorder(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials
) {
  const y = CARPET_SURFACE + 0.06;
  const ringDefs: Array<[number, number, ThreeNS.Material]> = [
    [53.4, 0.085, materials.gold],
    [54.9, 0.042, materials.turquoise],
    [65.1, 0.055, materials.ivory],
    [66.7, 0.095, materials.gold]
  ];
  for (const [radius, tube, material] of ringDefs) {
    const shadowRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.1, tube + 0.08, 6, 160),
      materials.shadow
    );
    shadowRing.rotation.x = Math.PI / 2;
    shadowRing.position.y = y - 0.02;
    shadowRing.renderOrder = 2;
    group.add(shadowRing);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 180), material);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y + 0.04;
    ring.renderOrder = 2;
    group.add(ring);
  }

  const count = direction === "isfahan" ? 28 : 24;
  const radius = 60.2;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const cartouches = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 8, 2.35, 1.48, Math.PI / 8), 0.075),
    materials.silk,
    count
  );
  const inlays = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 8, 1.4, 0.88, Math.PI / 8), 0.05),
    materials.silk,
    count
  );
  const studs = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.16, 0),
    materials.gold,
    count * 2
  );
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2 + Math.PI / count;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const scale = index % 2 === 0 ? 1 : 0.86;
    dummy.position.set(x, y + 0.04, z);
    dummy.rotation.set(0, -angle + Math.PI / 8, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    cartouches.setMatrixAt(index, dummy.matrix);
    const outer =
      index % 4 === 0
        ? palette.turquoise
        : index % 4 === 1
          ? palette.royal
          : index % 4 === 2
            ? palette.gold
            : palette.lapis;
    color.set(outer).lerp(new THREE.Color(palette.fieldMid), 0.18);
    cartouches.setColorAt(index, color);

    dummy.position.set(x, y + 0.105, z);
    dummy.rotation.set(0, -angle + Math.PI / 8, 0);
    dummy.scale.setScalar(scale * 0.92);
    dummy.updateMatrix();
    inlays.setMatrixAt(index, dummy.matrix);
    color
      .set(index % 2 === 0 ? palette.medallionAlt : palette.ivory)
      .lerp(new THREE.Color(palette.fieldMid), 0.12);
    inlays.setColorAt(index, color);

    for (let side = 0; side < 2; side += 1) {
      const studAngle = angle + (side === 0 ? -1 : 1) * (Math.PI / count);
      const studRadius = side === 0 ? 57.1 : 63.3;
      dummy.position.set(
        Math.cos(studAngle) * studRadius,
        y + 0.12,
        Math.sin(studAngle) * studRadius
      );
      dummy.rotation.set(0, -studAngle, Math.PI / 4);
      dummy.scale.set(0.9, 1.45, 0.9);
      dummy.updateMatrix();
      studs.setMatrixAt(index * 2 + side, dummy.matrix);
    }
  }
  cartouches.instanceMatrix.needsUpdate = true;
  if (cartouches.instanceColor) cartouches.instanceColor.needsUpdate = true;
  inlays.instanceMatrix.needsUpdate = true;
  if (inlays.instanceColor) inlays.instanceColor.needsUpdate = true;
  studs.instanceMatrix.needsUpdate = true;
  cartouches.renderOrder = 2;
  inlays.renderOrder = 2;
  studs.renderOrder = 2;
  group.add(cartouches, inlays, studs);

  // Four larger corner medallions anchor the main border at the diagonals.
  const cornerCount = 4;
  const corners = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 16, 4.1, 2.65, Math.PI / 16), 0.085),
    materials.silk,
    cornerCount
  );
  const cornerInlays = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 16, 2.25, 1.42, Math.PI / 16), 0.055),
    materials.silk,
    cornerCount
  );
  for (let index = 0; index < cornerCount; index += 1) {
    const angle = (index / cornerCount) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    dummy.position.set(x, y + 0.14, z);
    dummy.rotation.set(0, -angle + Math.PI / 16, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    corners.setMatrixAt(index, dummy.matrix);
    color
      .set(index % 2 === 0 ? palette.gold : palette.turquoise)
      .lerp(new THREE.Color(palette.fieldMid), 0.14);
    corners.setColorAt(index, color);

    dummy.position.set(x, y + 0.2, z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    cornerInlays.setMatrixAt(index, dummy.matrix);
    color
      .set(index % 2 === 0 ? palette.medallionAlt : palette.ivory)
      .lerp(new THREE.Color(palette.fieldMid), 0.1);
    cornerInlays.setColorAt(index, color);
  }
  corners.instanceMatrix.needsUpdate = true;
  if (corners.instanceColor) corners.instanceColor.needsUpdate = true;
  cornerInlays.instanceMatrix.needsUpdate = true;
  if (cornerInlays.instanceColor) cornerInlays.instanceColor.needsUpdate = true;
  corners.renderOrder = 2;
  cornerInlays.renderOrder = 2;
  group.add(corners, cornerInlays);
  void direction;
}

/**
 * Persianate illumination crown: stepped glazed muqarnas cells and tiled
 * finials replace the previous generic glass-petal / crystal accents. The
 * crown is laid into the carpet like a tiled dome seen from above, with a
 * restrained glazed pulse that is disabled under reduced motion.
 */
function addMuqarnasCrown(
  THREE: typeof ThreeNS,
  illuminationGroup: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials,
  quality: EffectiveQuality,
  animations: UniverseEnvironment["animations"]
) {
  const baseY = 0.96;
  const tiers: Array<{ count: number; radius: number; scale: number; y: number; phase: number }> =
    direction === "isfahan"
      ? [
          { count: 12, radius: 20.4, scale: 0.92, y: baseY, phase: 0 },
          { count: 8, radius: 25.6, scale: 1.14, y: baseY + 0.16, phase: Math.PI / 8 }
        ]
      : direction === "kashan"
        ? [
            { count: 8, radius: 20.8, scale: 1.02, y: baseY, phase: 0 },
            { count: 12, radius: 26.0, scale: 1.12, y: baseY + 0.16, phase: Math.PI / 12 }
          ]
        : [
            { count: 16, radius: 20.2, scale: 0.9, y: baseY, phase: 0 },
            { count: 12, radius: 25.8, scale: 1.1, y: baseY + 0.16, phase: Math.PI / 12 }
          ];
  const total = tiers.reduce((sum, tier) => sum + tier.count, 0);
  const cellGeometry = new THREE.ShapeGeometry(muqarnasCellShape(THREE));
  const cells = new THREE.InstancedMesh(cellGeometry, materials.glaze, total);
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const spin = new THREE.Quaternion();
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let instance = 0;
  tiers.forEach((tier, tierIndex) => {
    for (let index = 0; index < tier.count; index += 1) {
      const angle = (index / tier.count) * Math.PI * 2 + tier.phase;
      dummy.position.set(
        Math.cos(angle) * tier.radius,
        tier.y + (index % 2) * 0.035,
        Math.sin(angle) * tier.radius
      );
      spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
      dummy.quaternion.copy(spin).multiply(flat);
      dummy.scale.set(tier.scale * 0.84, tier.scale * 1.04, 1);
      dummy.updateMatrix();
      cells.setMatrixAt(instance, dummy.matrix);
      const tint =
        tierIndex === 0
          ? index % 3 === 0
            ? palette.turquoise
            : index % 3 === 1
              ? palette.lapis
              : palette.emerald
          : index % 3 === 0
            ? palette.ivory
            : index % 3 === 1
              ? palette.gold
              : palette.turquoiseLight;
      color.set(tint).lerp(new THREE.Color(palette.medallionAlt), tierIndex === 0 ? 0.24 : 0.36);
      cells.setColorAt(instance, color);
      instance += 1;
    }
  });
  cells.instanceMatrix.needsUpdate = true;
  if (cells.instanceColor) cells.instanceColor.needsUpdate = true;
  cells.renderOrder = 5;
  illuminationGroup.add(cells);

  // Gold and ivory ribs frame each muqarnas tier like glazed tile borders.
  const ribs: Array<[number, number, ThreeNS.Material]> = [
    [18.2, 0.075, materials.gold],
    [23.2, 0.055, materials.ivory],
    [28.6, 0.085, materials.gold]
  ];
  ribs.forEach(([radius, tube, material], index) => {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 140), material);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = baseY - 0.08 + index * 0.11;
    rib.renderOrder = 5;
    illuminationGroup.add(rib);
  });

  // Stepped star finials at the four diagonals read as tiled muqarnas
  // pinnacles from the elevated camera rather than faceted crystals.
  const finialTiers = 3;
  const finials = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 8, 1.45, 0.9, Math.PI / 8), 0.12),
    materials.silk,
    finialTiers * 4
  );
  let finialInstance = 0;
  for (let corner = 0; corner < 4; corner += 1) {
    const angle = (corner / 4) * Math.PI * 2 + Math.PI / 4;
    const radius = direction === "kashan" ? 27.2 : 28.4;
    for (let tier = 0; tier < finialTiers; tier += 1) {
      dummy.position.set(
        Math.cos(angle) * radius,
        baseY + 0.04 + tier * 0.22,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(0, -angle + tier * 0.2, 0);
      dummy.scale.setScalar(1 - tier * 0.24);
      dummy.updateMatrix();
      finials.setMatrixAt(finialInstance, dummy.matrix);
      color
        .set(tier === 0 ? palette.gold : tier === 1 ? palette.turquoise : palette.ivory)
        .lerp(new THREE.Color(palette.medallionAlt), 0.14);
      finials.setColorAt(finialInstance, color);
      finialInstance += 1;
    }
  }
  finials.instanceMatrix.needsUpdate = true;
  if (finials.instanceColor) finials.instanceColor.needsUpdate = true;
  finials.renderOrder = 5;
  illuminationGroup.add(finials);

  // Small gold tile seals between the tiers; one instanced draw.
  const sealCount = 12;
  const seals = new THREE.InstancedMesh(
    extrudeFlatShape(THREE, starShape(THREE, 4, 0.34, 0.2, Math.PI / 4), 0.05),
    materials.gold,
    sealCount
  );
  for (let index = 0; index < sealCount; index += 1) {
    const angle = (index / sealCount) * Math.PI * 2 + Math.PI / 12;
    dummy.position.set(Math.cos(angle) * 22.4, baseY + 0.14, Math.sin(angle) * 22.4);
    dummy.rotation.set(0, -angle + Math.PI / 4, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    seals.setMatrixAt(index, dummy.matrix);
  }
  seals.instanceMatrix.needsUpdate = true;
  seals.renderOrder = 5;
  illuminationGroup.add(seals);

  if (quality !== "low") {
    animations.push((time) => {
      materials.glaze.emissiveIntensity = 0.28 + Math.sin(time * 0.55) * 0.05;
    });
  }
  void palette;
}

function addMicroOrnament(
  THREE: typeof ThreeNS,
  micro: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials
) {
  // Dedicated transparent micro materials; the Atlas fades this whole group
  // smoothly with camera distance instead of toggling it visibly.
  const microSilk = materials.silk.clone();
  microSilk.transparent = true;
  microSilk.depthWrite = false;
  microSilk.opacity = 0.9;
  const microGold = materials.gold.clone();
  microGold.transparent = true;
  microGold.depthWrite = false;
  const microIvory = materials.ivory.clone();
  microIvory.transparent = true;
  microIvory.depthWrite = false;

  const stitchRings: Array<[number, number, string]> = [
    [6.9, 16, palette.turquoise],
    [12.6, 24, palette.gold],
    [19.5, 32, palette.ivory],
    [25.4, 40, palette.gold],
    [12, 18, palette.ivory],
    [21, 30, palette.gold],
    [30, 42, palette.turquoise],
    [40, 54, palette.gold],
    [52, 68, palette.ivory],
    [64, 82, palette.gold],
    [78, 98, palette.turquoise]
  ];
  if (direction === "isfahan") stitchRings.push([22.6, 32, palette.ivory]);
  const stitchCount = stitchRings.reduce((total, entry) => total + entry[1], 0);
  const stitches = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.06, 0.085, 0.56),
    microSilk,
    stitchCount
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let cursor = 0;
  for (const [radius, count, tint] of stitchRings) {
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      const scale = direction === "isfahan" && radius < 30 ? 0.76 : 1;
      dummy.position.set(
        Math.cos(angle) * (radius * scale),
        CARPET_SURFACE + 0.15,
        Math.sin(angle) * (radius * scale)
      );
      // Box depth runs radially across the ring.
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stitches.setMatrixAt(cursor, dummy.matrix);
      color.set(index % 4 === 0 ? palette.turquoiseLight : tint);
      color.lerp(new THREE.Color(palette.fieldMid), 0.16);
      stitches.setColorAt(cursor, color);
      cursor += 1;
    }
  }
  stitches.instanceMatrix.needsUpdate = true;
  if (stitches.instanceColor) stitches.instanceColor.needsUpdate = true;
  micro.add(stitches);

  // Tiny gold knots around the outer medallion petals.
  const knotCount = 48;
  const knots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.1, 6, 6),
    microGold,
    knotCount
  );
  for (let index = 0; index < knotCount; index += 1) {
    const angle = (index / knotCount) * Math.PI * 2;
    const radius = index % 2 === 0 ? 33.5 : 35.5;
    dummy.position.set(
      Math.cos(angle) * radius,
      CARPET_SURFACE + 0.16,
      Math.sin(angle) * radius
    );
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.6, 1);
    dummy.updateMatrix();
    knots.setMatrixAt(index, dummy.matrix);
  }
  knots.instanceMatrix.needsUpdate = true;
  micro.add(knots);

  // Engraved diamond ticks at the cardinal directions.
  const cardinal = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.19, 0),
    microIvory,
    8
  );
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const radius = index % 2 === 0 ? 37.5 : 40.5;
    dummy.position.set(
      Math.cos(angle) * radius,
      CARPET_SURFACE + 0.17,
      Math.sin(angle) * radius
    );
    dummy.rotation.set(0, angle, Math.PI / 4);
    dummy.scale.set(1, 1.8, 1);
    dummy.updateMatrix();
    cardinal.setMatrixAt(index, dummy.matrix);
  }
  cardinal.instanceMatrix.needsUpdate = true;
  micro.add(cardinal);
}

/* ------------------------------------------------------------------------- */
/* Labels and lighting                                                        */
/* ------------------------------------------------------------------------- */

function addRegionLabels(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  labels: Record<string, string>,
  direction: ArtDirection
) {
  const factor = direction === "isfahan" ? 0.9 : 1;
  const positions: Record<string, [number, number, number]> = {
    TOPIC: [0, 3.8, -6.5],
    PAPER: [-23 * factor, 1.6, -17 * factor],
    FINDING: [25 * factor, 1.6, -21 * factor],
    REPORT: [-33 * factor, 1.6, 25 * factor],
    TASK: [35 * factor, 1.6, 33 * factor]
  };
  for (const [type, position] of Object.entries(positions)) {
    const label = makeRegionLabel(THREE, labels[type] ?? type);
    label.position.set(...position);
    group.add(label);
  }
}

function makeRegionLabel(THREE: typeof ThreeNS, text: string): ThreeNS.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, 512, 112);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = "600 25px Inter, Segoe UI, sans-serif";
    context.fillStyle = "rgba(244,236,216,0.92)";
    context.fillText(text.toUpperCase(), 256, 40);
    context.strokeStyle = "rgba(195,160,94,0.72)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(204, 69);
    context.lineTo(308, 69);
    context.stroke();
    context.fillStyle = "rgba(130,229,215,0.95)";
    context.save();
    context.translate(256, 82);
    context.rotate(Math.PI / 4);
    context.fillRect(-3.5, -3.5, 7, 7);
    context.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
      toneMapped: false
    })
  );
  sprite.scale.set(17, 3.72, 1);
  return sprite;
}

function addLighting(THREE: typeof ThreeNS, group: ThreeNS.Group, palette: Palette) {
  group.add(new THREE.HemisphereLight(0xb4d1f7, 0x142640, 1.12));

  const key = new THREE.DirectionalLight(0xffe2b5, 1.78);
  key.position.set(72, 116, 58);
  group.add(key);

  const fill = new THREE.DirectionalLight(0x5b8cdc, 0.78);
  fill.position.set(-86, 62, -58);
  group.add(fill);

  const silk = new THREE.PointLight(new THREE.Color(palette.turquoise), 46, 106, 1.65);
  silk.position.set(0, 20, 0);
  group.add(silk);
}

/* ------------------------------------------------------------------------- */
/* Canvas ornament helpers                                                    */
/* ------------------------------------------------------------------------- */

function drawLachakAnchor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angle: number,
  palette: Palette
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  drawPetal(ctx, 0, 0, size * 1.15, size * 0.5, 0, palette.medallionAlt, palette.gold, 0.82);
  drawPetal(ctx, size * 0.3, 0, size * 0.8, size * 0.36, 0, palette.medallion, palette.gold, 0.56);
  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  points: number,
  outer: number,
  inner: number,
  rotation: number,
  fill: string,
  stroke: string,
  lineWidth: number,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index / (points * 2)) * Math.PI * 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  if (fill && fill !== "rgba(0,0,0,0)") {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
  stroke: string,
  lineWidth: number,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx + radius, cy);
  ctx.lineTo(cx, cy + radius);
  ctx.lineTo(cx - radius, cy);
  ctx.closePath();
  if (fill && fill !== "rgba(0,0,0,0)") {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawScallop(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  lobes: number,
  fill: string,
  stroke: string,
  lineWidth: number
) {
  ctx.save();
  ctx.beginPath();
  for (let index = 0; index <= lobes * 2; index += 1) {
    const angle = (index / (lobes * 2)) * Math.PI * 2;
    const bump = index % 2 === 0 ? 1 : 0.94;
    const x = cx + Math.cos(angle) * radius * bump;
    const y = cy + Math.sin(angle) * radius * bump;
    if (index === 0) ctx.moveTo(x, y);
    else {
      const prevAngle = ((index - 1) / (lobes * 2)) * Math.PI * 2;
      const mid = (prevAngle + angle) / 2;
      const ctrl = radius * 1.05;
      ctx.quadraticCurveTo(
        cx + Math.cos(mid) * ctrl,
        cy + Math.sin(mid) * ctrl,
        x,
        y
      );
    }
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();
}

function drawRosette(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  petals: number,
  fill: string,
  stroke: string,
  centerRadius: number,
  centerFill: string
) {
  for (let index = 0; index < petals; index += 1) {
    const angle = (index / petals) * Math.PI * 2;
    drawPetal(
      ctx,
      cx + Math.cos(angle) * radius * 0.58,
      cy + Math.sin(angle) * radius * 0.58,
      radius * 0.34,
      radius * 0.13,
      angle,
      fill,
      stroke,
      1
    );
  }
  ctx.save();
  ctx.fillStyle = centerFill;
  ctx.beginPath();
  ctx.arc(cx, cy, centerRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawPetal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  fill: string,
  stroke: string,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, rx * 0.06);
  ctx.stroke();
  ctx.restore();
}

function drawFloret(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
  stroke: string,
  alpha = 1
) {
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    drawPetal(
      ctx,
      cx + Math.cos(angle) * radius * 0.52,
      cy + Math.sin(angle) * radius * 0.52,
      radius * 0.42,
      radius * 0.22,
      angle,
      fill,
      stroke,
      alpha
    );
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------------- */
/* 3D shape helpers                                                           */
/* ------------------------------------------------------------------------- */

function extrudeFlatShape(
  THREE: typeof ThreeNS,
  shape: ThreeNS.Shape,
  depth: number
): ThreeNS.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 12
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function starBandShape(
  THREE: typeof ThreeNS,
  points: number,
  outer: number,
  inner: number,
  holeRadius: number
): ThreeNS.Shape {
  const shape = new THREE.Shape();
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = Math.PI / points + (index / (points * 2)) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const hole = new THREE.Path();
  const segments = 72;
  for (let index = 0; index <= segments; index += 1) {
    const angle = -(index / segments) * Math.PI * 2;
    const x = Math.cos(angle) * holeRadius;
    const y = Math.sin(angle) * holeRadius;
    if (index === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

function lachakShape(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 2.25);
  shape.bezierCurveTo(0.85, 1.75, 1.65, 0.95, 1.55, 0.08);
  shape.bezierCurveTo(1.5, -0.65, 0.95, -1.15, 0.35, -0.92);
  shape.bezierCurveTo(0.15, -0.85, 0.08, -0.72, 0, -0.5);
  shape.bezierCurveTo(-0.08, -0.72, -0.15, -0.85, -0.35, -0.92);
  shape.bezierCurveTo(-0.95, -1.15, -1.5, -0.65, -1.55, 0.08);
  shape.bezierCurveTo(-1.65, 0.95, -0.85, 1.75, 0, 2.25);
  shape.closePath();
  return shape;
}

function botehShape(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.9);
  shape.bezierCurveTo(1.25, -1.25, 1.38, 0.25, 0.55, 1.35);
  shape.bezierCurveTo(0.15, 1.95, -0.65, 2.05, -0.95, 1.45);
  shape.bezierCurveTo(-1.35, 0.7, -0.85, -0.25, -0.35, -0.55);
  shape.bezierCurveTo(0.05, -0.8, 0.15, -1.25, 0, -1.9);
  shape.closePath();
  return shape;
}

function starShape(
  THREE: typeof ThreeNS,
  points: number,
  outer: number,
  inner: number,
  rotation: number
): ThreeNS.Shape {
  const shape = new THREE.Shape();
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index / (points * 2)) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function muqarnasCellShape(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.65);
  shape.bezierCurveTo(0.72, -1.2, 1.02, -0.35, 0.94, 0.45);
  shape.bezierCurveTo(0.86, 1.05, 0.42, 1.45, 0, 1.8);
  shape.bezierCurveTo(-0.42, 1.45, -0.86, 1.05, -0.94, 0.45);
  shape.bezierCurveTo(-1.02, -0.35, -0.72, -1.2, 0, -1.65);
  shape.closePath();
  return shape;
}

function petalGeometryShape(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.4);
  shape.bezierCurveTo(1.1, -0.7, 1.15, 0.8, 0, 1.6);
  shape.bezierCurveTo(-1.15, 0.8, -1.1, -0.7, 0, -1.4);
  shape.closePath();
  return shape;
}

function crownPetalShape(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.55);
  shape.bezierCurveTo(0.55, -0.75, 0.66, 0.75, 0, 1.68);
  shape.bezierCurveTo(-0.66, 0.75, -0.55, -0.75, 0, -1.55);
  shape.closePath();
  return shape;
}
