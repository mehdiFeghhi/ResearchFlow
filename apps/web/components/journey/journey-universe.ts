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
  /** Translucent spatial crown; kept separate so quality can stay restrained. */
  glass: ThreeNS.Group;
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
    skyTop: "#07142d",
    skyMid: "#0c2144",
    skyHorizon: "#1b416e",
    fog: "#10294d",
    fieldCenter: "#17427a",
    fieldMid: "#133361",
    fieldOuter: "#0e274e",
    fieldDeep: "#0a1c3c",
    royal: "#285b9b",
    indigo: "#101d42",
    lapis: "#173a70",
    gold: "#c3a05e",
    goldDark: "#7f6235",
    ivory: "#ece2c8",
    turquoise: "#35cfc4",
    turquoiseLight: "#82e5d7",
    amethyst: "#9b8fd6",
    emerald: "#58b8a4",
    accent: "#a64c62",
    medallion: "#102f60",
    medallionAlt: "#0c254d"
  },
  isfahan: {
    skyTop: "#081831",
    skyMid: "#102a50",
    skyHorizon: "#204a78",
    fog: "#122e53",
    fieldCenter: "#1c487e",
    fieldMid: "#143763",
    fieldOuter: "#0f294f",
    fieldDeep: "#0b1f40",
    royal: "#2f67a6",
    indigo: "#122149",
    lapis: "#1a4179",
    gold: "#cfb77d",
    goldDark: "#887347",
    ivory: "#f1e8d0",
    turquoise: "#49d9cf",
    turquoiseLight: "#9bf0e4",
    amethyst: "#a99cdd",
    emerald: "#66c7b7",
    accent: "#6c92cb",
    medallion: "#164070",
    medallionAlt: "#112f5b"
  },
  kashan: {
    skyTop: "#07132a",
    skyMid: "#0c1f40",
    skyHorizon: "#193b67",
    fog: "#0f2648",
    fieldCenter: "#163c6c",
    fieldMid: "#12305a",
    fieldOuter: "#0c2145",
    fieldDeep: "#081a36",
    royal: "#24548f",
    indigo: "#0f1c40",
    lapis: "#153566",
    gold: "#d0ab67",
    goldDark: "#735a32",
    ivory: "#efe5cb",
    turquoise: "#2db8b2",
    turquoiseLight: "#7fe0d4",
    amethyst: "#8f86cf",
    emerald: "#4ea999",
    accent: "#9c3b52",
    medallion: "#0d284f",
    medallionAlt: "#0a2044"
  }
};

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
  const glass = new THREE.Group();
  glass.name = "environment-glass";
  group.add(micro, glass);

  const materials = createMaterials(THREE, palette, quality);

  addAtmosphere(THREE, group, palette, glowTexture, quality, animations);
  addInfiniteField(THREE, group, palette, materials);
  addRegionRings(THREE, group, palette, materials);
  addMedallionRelief(THREE, group, direction, palette, materials);
  addFieldRelief(THREE, group, direction, palette, materials);
  addGlassCrown(THREE, glass, direction, palette, materials, quality, animations);
  addMicroOrnament(THREE, micro, direction, palette, materials);
  addRegionLabels(THREE, group, labels, direction);
  addLighting(THREE, group, palette);

  return {
    group,
    floorY: () => CARPET_SURFACE,
    animations,
    camera: {
      position: [0, 66, 80],
      target: [0, 0, 1]
    },
    fogColor: new THREE.Color(palette.fog).getHex(),
    fogDensity: 0.00135,
    shadows: { enabled: false, mapSize: 0, extent: 0 },
    stats: { ornaments: direction === "tabriz" ? 96 : direction === "isfahan" ? 72 : 64, stitches: 88 },
    micro,
    glass,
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
  glass: ThreeNS.MeshPhysicalMaterial;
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
    applyWeaveShader(field, 10.5, 0.8);
    applyWeaveShader(core, 13.5, 0.7);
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
    color: new THREE.Color(palette.goldDark).lerp(new THREE.Color(palette.gold), 0.35),
    roughness: 0.56,
    metalness: 0.4,
    emissive: new THREE.Color("#1d160a"),
    emissiveIntensity: 0.18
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
    opacity: 0.62,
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
  const glass = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(palette.turquoiseLight),
    transparent: true,
    opacity: 0.2,
    roughness: 0.08,
    metalness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    emissive: new THREE.Color(palette.turquoise),
    emissiveIntensity: 0.34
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
    glass,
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
        float weaveDetail = clamp(1.0 - weaveW * 0.75, 0.0, 1.0);
        float warp = sin(weaveUv.x) * 0.5 + 0.5;
        float weft = sin(weaveUv.y + (warp > 0.5 ? 1.5707963 : 0.0)) * 0.5 + 0.5;
        float cell = step(0.0, sin(weaveUv.x * 0.5 + weaveUv.y * 0.5));
        float thread = mix(warp, weft, cell);
        float threadSheen = mix(0.5, thread, weaveDetail);
        diffuseColor.rgb *= 1.0 + (threadSheen - 0.5) * 0.26 * uWeaveStrength;
        // silk warp catches slightly warmer light, weft slightly cooler.
        diffuseColor.rgb += vec3(0.03, 0.025, 0.015) * (weaveDetail * cell * uWeaveStrength);`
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
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let index = 0; index < count; index += 1) {
    const radius = 220 + Math.random() * 400;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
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

    // Broad concentric garden bands continue the woven world to the horizon.
    const bandRadii = [150, 196, 246, 304, 380, 476, 600, 760, 960, 1220];
    bandRadii.forEach((radius, index) => {
      const px = toPx(radius);
      ctx.beginPath();
      ctx.arc(c, c, px, 0, Math.PI * 2);
      ctx.strokeStyle = index % 2 === 0 ? palette.gold : palette.turquoise;
      ctx.globalAlpha = index < 3 ? 0.28 : Math.max(0.045, 0.24 - index * 0.023);
      ctx.lineWidth = index < 3 ? 2.2 : 1.5;
      ctx.stroke();
      if (index < 6) {
        ctx.beginPath();
        ctx.arc(c, c, px - (index % 2 === 0 ? 4 : -4), 0, Math.PI * 2);
        ctx.strokeStyle = palette.ivory;
        ctx.globalAlpha = Math.max(0.04, 0.16 - index * 0.02);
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
      ctx.globalAlpha = 0.17;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(toPx(146), 0);
      ctx.lineTo(toPx(900), 0);
      ctx.stroke();
      ctx.strokeStyle = palette.turquoise;
      ctx.globalAlpha = 0.08;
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
        const alpha = Math.max(0.07, 0.32 - ringIndex * 0.055);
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

    // Soft horizon veil so the outer field dissolves into the sky.
    const veil = ctx.createRadialGradient(c, c, c * 0.36, c, c, c);
    veil.addColorStop(0, "rgba(17,42,77,0)");
    veil.addColorStop(0.62, "rgba(17,42,77,0.14)");
    veil.addColorStop(1, "rgba(27,65,110,0.92)");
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
    ctx.globalAlpha = index % 2 === 0 ? 0.58 : 0.46;
    ctx.lineWidth = Math.max(1.6, toPx(0.17));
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
        index < 8 ? 0.88 : 0.72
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
          index < 8 ? 0.88 : 0.68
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
      0.56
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
      new THREE.TorusGeometry(radius, index === 0 ? 0.06 : 0.045, 6, 160),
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

  // Three rings of sculpted petals: court rosette, inner lotus, outer orbit.
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const spin = new THREE.Quaternion();
  const dummy = new THREE.Object3D();
  const petalShape = petalGeometryShape(THREE);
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
    0.42,
    0.31,
    0.1,
    [palette.gold, palette.medallionAlt, palette.turquoise, palette.medallionAlt],
    Math.PI / outerCount
  );
  placePetalRing(
    direction === "kashan" ? 16 : 24,
    26.4 * scale,
    0.62,
    0.38,
    0.22,
    [palette.turquoise, palette.medallionAlt, palette.gold, palette.medallionAlt],
    Math.PI / 24
  );
  placePetalRing(
    direction === "isfahan" ? 12 : 16,
    9.5 * scale,
    0.38,
    0.24,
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

function addGlassCrown(
  THREE: typeof ThreeNS,
  glassGroup: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials,
  quality: EffectiveQuality,
  animations: UniverseEnvironment["animations"]
) {
  const count = direction === "isfahan" ? 16 : direction === "kashan" ? 8 : 12;
  const petalShape = crownPetalShape(THREE);
  const petals = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(petalShape),
    materials.glass,
    count
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const baseRadius = direction === "isfahan" ? 21.5 : 23.2;
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2 + Math.PI / count;
    const radius = baseRadius;
    dummy.position.set(Math.cos(angle) * radius, 1.82, Math.sin(angle) * radius);
    // Petal long axis rises vertically; leaf plane faces radially outward.
    dummy.rotation.set(0, Math.PI / 2 - angle, 0);
    dummy.rotation.z = -0.18;
    dummy.scale.set(direction === "isfahan" ? 0.78 : 0.92, direction === "isfahan" ? 0.78 : 0.98, 1);
    dummy.updateMatrix();
    petals.setMatrixAt(index, dummy.matrix);
    color.set(
      index % 3 === 0
        ? palette.turquoiseLight
        : index % 3 === 1
          ? palette.amethyst
          : palette.ivory
    );
    petals.setColorAt(index, color);
  }
  petals.instanceMatrix.needsUpdate = true;
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  petals.renderOrder = 6;
  glassGroup.add(petals);

  // Rising faceted crystals at the four diagonals; restrained punctuation.
  const crystalCount = 4;
  const crystals = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.52, 0),
    materials.glass,
    crystalCount
  );
  for (let index = 0; index < crystalCount; index += 1) {
    const angle = (index / crystalCount) * Math.PI * 2 + Math.PI / 4;
    const radius = direction === "kashan" ? 27 : 29;
    dummy.position.set(Math.cos(angle) * radius, 1.12, Math.sin(angle) * radius);
    dummy.rotation.set(0.2, angle, 0.1);
    dummy.scale.set(0.48, 1.45, 0.48);
    dummy.updateMatrix();
    crystals.setMatrixAt(index, dummy.matrix);
    color.set(index % 2 === 0 ? palette.turquoiseLight : palette.ivory);
    crystals.setColorAt(index, color);
  }
  crystals.instanceMatrix.needsUpdate = true;
  if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
  crystals.renderOrder = 6;
  glassGroup.add(crystals);

  // Gold sockets anchor each crystal into the woven surface.
  const sockets = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.44, 0.075, 6, 24),
    materials.gold,
    crystalCount
  );
  for (let index = 0; index < crystalCount; index += 1) {
    const angle = (index / crystalCount) * Math.PI * 2 + Math.PI / 4;
    const radius = direction === "kashan" ? 27 : 29;
    dummy.position.set(Math.cos(angle) * radius, CARPET_SURFACE + 0.14, Math.sin(angle) * radius);
    dummy.rotation.set(Math.PI / 2, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    sockets.setMatrixAt(index, dummy.matrix);
  }
  sockets.instanceMatrix.needsUpdate = true;
  glassGroup.add(sockets);

  if (quality !== "low") {
    animations.push((time) => {
      materials.glass.opacity = 0.18 + Math.sin(time * 0.55) * 0.03;
      materials.turquoise.emissiveIntensity = 0.98 + Math.sin(time * 0.7) * 0.1;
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
  const stitchRings: Array<[number, number, string]> = [
    [6.9, 16, palette.turquoise],
    [12.6, 24, palette.gold],
    [19.5, 32, palette.ivory],
    [25.4, 40, palette.gold]
  ];
  if (direction === "isfahan") stitchRings.push([22.6, 32, palette.ivory]);
  const stitchCount = stitchRings.reduce((total, entry) => total + entry[1], 0);
  const stitches = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.075, 0.11, 0.72),
    materials.silk.clone(),
    stitchCount
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let cursor = 0;
  for (const [radius, count, tint] of stitchRings) {
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      const scale = direction === "isfahan" ? 0.76 : 1;
      dummy.position.set(
        Math.cos(angle) * (radius * scale),
        CARPET_SURFACE + 0.2,
        Math.sin(angle) * (radius * scale)
      );
      // Box depth runs radially across the ring.
      dummy.rotation.set(0, Math.PI / 2 - angle, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stitches.setMatrixAt(cursor, dummy.matrix);
      color.set(index % 4 === 0 ? palette.turquoiseLight : tint);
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
    new THREE.SphereGeometry(0.11, 6, 6),
    materials.gold,
    knotCount
  );
  for (let index = 0; index < knotCount; index += 1) {
    const angle = (index / knotCount) * Math.PI * 2;
    const radius = index % 2 === 0 ? 33.5 : 35.5;
    dummy.position.set(
      Math.cos(angle) * radius,
      CARPET_SURFACE + 0.18,
      Math.sin(angle) * radius
    );
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 0.6, 1);
    dummy.updateMatrix();
    knots.setMatrixAt(index, dummy.matrix);
  }
  knots.instanceMatrix.needsUpdate = true;
  micro.add(knots);

  // Engraved diamond ticks at the four cardinal directions.
  const cardinal = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.22, 0),
    materials.ivory,
    8
  );
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    const radius = index % 2 === 0 ? 37.5 : 40.5;
    dummy.position.set(
      Math.cos(angle) * radius,
      CARPET_SURFACE + 0.2,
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
