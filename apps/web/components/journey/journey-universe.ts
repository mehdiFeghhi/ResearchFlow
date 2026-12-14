import type * as ThreeNS from "three";
import type { AtlasNode } from "@/components/journey/journey-model";

/**
 * Persian Cosmic Carpet — the Research Journey as a woven universe.
 *
 * The carpet is a 2.5D projection of the canonical Journey data: the polar
 * layout is read as concentric carpet ornament, researcher paths become silk
 * threads above the pile, and every node is a single canonical resource set
 * into the weave. No architectural entity, duplicate node, or fake relationship
 * is created here.
 *
 * Three coherent carpet traditions are available as art directions:
 *  - Tabriz: dense medallion, layered borders, fine mirrored arabesque.
 *  - Isfahan: airy floral scrollwork, delicate ivory and gold.
 *  - Kashan: bold central medallion, strong corner lachak, geometric lattice.
 */

export type ArtDirection = "tabriz" | "isfahan" | "kashan";

/**
 * The direction chosen after the three-concept comparison. The studio can still
 * render every concept from the same canonical snapshot.
 */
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
};

export const CARPET_WIDTH = 156;
export const CARPET_HEIGHT = 117;
export const CARPET_BORDER = 15;
export const CARPET_SURFACE = 0.32;

type Palette = {
  ground: string;
  field: string;
  fieldEdge: string;
  border: string;
  borderAlt: string;
  gold: string;
  ivory: string;
  turquoise: string;
  accent: string;
  medallion: string;
};

const PALETTES: Record<ArtDirection, Palette> = {
  tabriz: {
    ground: "#040f26",
    field: "#102757",
    fieldEdge: "#081733",
    border: "#081a3e",
    borderAlt: "#173870",
    gold: "#c9a25b",
    ivory: "#eadfc2",
    turquoise: "#35d6c2",
    accent: "#8b2e4c",
    medallion: "#0b2049"
  },
  isfahan: {
    ground: "#05142c",
    field: "#0d2b53",
    fieldEdge: "#071b38",
    border: "#0a2045",
    borderAlt: "#174168",
    gold: "#d2b878",
    ivory: "#f1e7ce",
    turquoise: "#4fe0cf",
    accent: "#6f8fc9",
    medallion: "#123764"
  },
  kashan: {
    ground: "#040e27",
    field: "#091b45",
    fieldEdge: "#061231",
    border: "#071536",
    borderAlt: "#103066",
    gold: "#d4af6a",
    ivory: "#f2e8cc",
    turquoise: "#22b8b0",
    accent: "#8e2f45",
    medallion: "#0a214f"
  }
};

type CarpetBuild = {
  texture: ThreeNS.CanvasTexture;
  bump: ThreeNS.CanvasTexture;
  medallionRadius: number;
  starCount: number;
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
  group.name = `carpet-${direction}`;
  const animations: UniverseEnvironment["animations"] = [];
  const palette = PALETTES[direction];

  const carpet = makeCarpetTexture(THREE, direction, quality);
  const materials = createCarpetMaterials(THREE, palette, carpet);

  addCosmos(THREE, group, glowTexture);
  addCarpet(THREE, group, direction, palette, carpet, materials, animations);
  addMedallion(THREE, group, direction, palette, carpet, materials, animations);
  addBorderOrnaments(THREE, group, direction, palette, materials, carpet);
  addRegionRings(THREE, group, materials);
  addRegionLabels(THREE, group, labels);
  addLighting(THREE, group);

  return {
    group,
    floorY: () => CARPET_SURFACE,
    animations,
    camera: {
      position: [0, 112, 136],
      target: [0, 0, 10]
    },
    fogColor: 0x030711,
    fogDensity: 0.0011,
    shadows: { enabled: false, mapSize: 0, extent: 0 },
    stats: { ornaments: carpet.starCount, stitches: 0 }
  };
}

/* ------------------------------------------------------------------------- */
/* Materials                                                                  */
/* ------------------------------------------------------------------------- */

type CarpetMaterials = {
  carpet: ThreeNS.MeshStandardMaterial;
  base: ThreeNS.MeshStandardMaterial;
  gold: ThreeNS.MeshStandardMaterial;
  ivory: ThreeNS.MeshStandardMaterial;
  turquoise: ThreeNS.MeshStandardMaterial;
  turquoiseGlow: ThreeNS.MeshBasicMaterial;
};

function createCarpetMaterials(
  THREE: typeof ThreeNS,
  palette: Palette,
  carpet: CarpetBuild
): CarpetMaterials {
  const carpetMaterial = new THREE.MeshStandardMaterial({
    map: carpet.texture,
    bumpMap: carpet.bump,
    bumpScale: 0.045,
    roughness: 0.82,
    metalness: 0.12,
    color: 0xffffff
  });
  const base = new THREE.MeshStandardMaterial({
    color: 0x0a1226,
    roughness: 0.94,
    metalness: 0.05
  });
  const gold = new THREE.MeshStandardMaterial({
    color: palette.gold,
    roughness: 0.34,
    metalness: 0.72,
    emissive: 0x3a2a10,
    emissiveIntensity: 0.35
  });
  const ivory = new THREE.MeshStandardMaterial({
    color: palette.ivory,
    roughness: 0.58,
    metalness: 0.16,
    emissive: 0x2a2617,
    emissiveIntensity: 0.28
  });
  const turquoise = new THREE.MeshStandardMaterial({
    color: 0x0c4b50,
    emissive: 0x2dd4bf,
    emissiveIntensity: 1.15,
    roughness: 0.36,
    metalness: 0.32
  });
  const turquoiseGlow = new THREE.MeshBasicMaterial({
    color: 0x5eead4,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  });
  return {
    carpet: carpetMaterial,
    base,
    gold,
    ivory,
    turquoise,
    turquoiseGlow
  };
}

/* ------------------------------------------------------------------------- */
/* Cosmic setting                                                             */
/* ------------------------------------------------------------------------- */

function addCosmos(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  glowTexture: ThreeNS.Texture
) {
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(220, 170),
    new THREE.MeshBasicMaterial({
      map: makeSoftDisc(THREE),
      color: 0x000000,
      transparent: true,
      opacity: 0.58,
      depthWrite: false
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -13;
  group.add(shadow);

  const underglow = new THREE.Mesh(
    new THREE.PlaneGeometry(238, 184),
    new THREE.MeshBasicMaterial({
      map: makeSoftDisc(THREE),
      color: 0x1c7f8e,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    })
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = -12.8;
  group.add(underglow);

  const positions = new Float32Array(1400 * 3);
  const colors = new Float32Array(1400 * 3);
  const color = new THREE.Color();
  for (let index = 0; index < 1400; index += 1) {
    const radius = 340 + Math.random() * 220;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[index * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[index * 3 + 1] = Math.cos(phi) * radius * 0.62 + 12;
    positions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    color.setHSL(0.47 + Math.random() * 0.14, 0.3, 0.58 + Math.random() * 0.32);
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const stars = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 0.9,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      sizeAttenuation: true,
      fog: false,
      toneMapped: false
    })
  );
  stars.frustumCulled = false;
  group.add(stars);

  const nebulae: Array<[number, number, number, number, number]> = [
    [-190, 58, -280, 150, 0x1f5f8f],
    [220, 90, -330, 180, 0x3a2d78],
    [40, -100, -260, 140, 0x1c6b74],
    [0, 34, -170, 210, 0x1b4f7a]
  ];
  for (const [x, y, z, size, tint] of nebulae) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: tint,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      })
    );
    sprite.position.set(x, y, z);
    sprite.scale.set(size, size, 1);
    group.add(sprite);
  }
}

/* ------------------------------------------------------------------------- */
/* Carpet body, trim and fringe                                               */
/* ------------------------------------------------------------------------- */

function addCarpet(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  carpet: CarpetBuild,
  materials: CarpetMaterials,
  animations: UniverseEnvironment["animations"]
) {
  void animations;
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(CARPET_WIDTH, 0.56, CARPET_HEIGHT),
    materials.base
  );
  base.position.y = 0;
  group.add(base);

  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(CARPET_WIDTH, CARPET_HEIGHT),
    materials.carpet
  );
  top.rotation.x = -Math.PI / 2;
  top.position.y = CARPET_SURFACE;
  group.add(top);

  const trimThickness = direction === "kashan" ? 0.58 : 0.44;
  const trimHeight = 0.16;
  for (const side of [-1, 1]) {
    const horizontal = new THREE.Mesh(
      new THREE.BoxGeometry(CARPET_WIDTH + 0.5, trimHeight, trimThickness),
      materials.gold
    );
    horizontal.position.set(0, CARPET_SURFACE + 0.06, side * (CARPET_HEIGHT / 2));
    group.add(horizontal);

    const vertical = new THREE.Mesh(
      new THREE.BoxGeometry(trimThickness, trimHeight, CARPET_HEIGHT + 0.5),
      materials.gold
    );
    vertical.position.set(side * (CARPET_WIDTH / 2), CARPET_SURFACE + 0.06, 0);
    group.add(vertical);
  }

  const innerInset = CARPET_BORDER + 0.9;
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(
      new THREE.BoxGeometry(CARPET_WIDTH - innerInset * 2, 0.05, 0.14),
      materials.turquoise
    );
    line.position.set(0, CARPET_SURFACE + 0.05, side * (CARPET_HEIGHT / 2 - innerInset));
    group.add(line);
    const lineV = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.05, CARPET_HEIGHT - innerInset * 2),
      materials.turquoise
    );
    lineV.position.set(side * (CARPET_WIDTH / 2 - innerInset), CARPET_SURFACE + 0.05, 0);
    group.add(lineV);
  }

  // Fringe: two hand-knotted edges, one line-segment draw.
  const fringe: number[] = [];
  const fringeColor: number[] = [];
  const color = new THREE.Color(palette.ivory);
  const step = direction === "kashan" ? 3.4 : 2.7;
  for (const side of [-1, 1]) {
    for (let x = -CARPET_WIDTH / 2 + 4; x <= CARPET_WIDTH / 2 - 4; x += step) {
      const length = 1.5 + ((Math.abs(x) * 7) % 10) / 12;
      fringe.push(x, CARPET_SURFACE - 0.05, side * (CARPET_HEIGHT / 2 + 0.2));
      fringe.push(x + 0.35, CARPET_SURFACE - 0.18, side * (CARPET_HEIGHT / 2 + length));
      fringeColor.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
  }
  const fringeGeometry = new THREE.BufferGeometry();
  fringeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(fringe, 3));
  fringeGeometry.setAttribute("color", new THREE.Float32BufferAttribute(fringeColor, 3));
  const fringeMesh = new THREE.LineSegments(
    fringeGeometry,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.58,
      depthWrite: false
    })
  );
  group.add(fringeMesh);

}

/* ------------------------------------------------------------------------- */
/* Raised medallion                                                           */
/* ------------------------------------------------------------------------- */

function addMedallion(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  carpet: CarpetBuild,
  materials: CarpetMaterials,
  animations: UniverseEnvironment["animations"]
) {
  const radius = carpet.medallionRadius;
  const y = CARPET_SURFACE + 0.035;
  const rings: Array<[number, number, ThreeNS.Material]> = [
    [radius * 1.005, 0.22, materials.ivory],
    [radius * 0.705, 0.15, materials.gold],
    [radius * 0.36, 0.2, materials.turquoise],
    [radius * 0.17, 0.12, materials.gold]
  ];
  if (direction === "isfahan") {
    rings.push([radius * 0.88, 0.09, materials.gold]);
  }
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x01030a,
    transparent: true,
    opacity: 0.55,
    depthWrite: false
  });
  for (const [ringRadius, width, material] of rings) {
    const shadowRing = new THREE.Mesh(
      new THREE.RingGeometry(
        Math.max(0.1, ringRadius - width / 2 - 0.08),
        ringRadius + width / 2 + 0.1,
        160
      ),
      shadowMaterial
    );
    shadowRing.rotation.x = -Math.PI / 2;
    shadowRing.position.y = y - 0.015;
    group.add(shadowRing);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.1, ringRadius - width / 2), ringRadius + width / 2, 160),
      material
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    group.add(ring);
  }

  const star = new THREE.Mesh(
    new THREE.ShapeGeometry(starShape(THREE, direction === "kashan" ? 8 : 16, 5.6, 2.8, Math.PI / 2)),
    materials.gold
  );
  star.rotation.x = -Math.PI / 2;
  star.position.y = y + 0.012;
  group.add(star);

  const center = new THREE.Mesh(
    new THREE.ShapeGeometry(starShape(THREE, 8, 2.4, 1.15, Math.PI / 8)),
    materials.turquoise
  );
  center.rotation.x = -Math.PI / 2;
  center.position.y = y + 0.02;
  group.add(center);

  // A single instanced petal ring gives the medallion real woven relief.
  const petalCount = direction === "isfahan" ? 20 : 32;
  const petalShape = petalGeometryShape(THREE);
  const stitchMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.35
  });
  const petals = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(petalShape),
    stitchMaterial,
    petalCount
  );
  const stitchColor = new THREE.Color();
  const dummy = new THREE.Object3D();
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const spin = new THREE.Quaternion();
  const petalRadius = radius * 0.56;
  for (let index = 0; index < petalCount; index += 1) {
    const angle = (index / petalCount) * Math.PI * 2;
    dummy.position.set(
      Math.cos(angle) * petalRadius,
      y + 0.006,
      Math.sin(angle) * petalRadius
    );
    spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
    dummy.quaternion.copy(spin).multiply(flat);
    dummy.scale.setScalar(direction === "isfahan" ? 0.24 : 0.16);
    dummy.updateMatrix();
    petals.setMatrixAt(index, dummy.matrix);
    stitchColor.set(index % 5 === 0 ? "#2dd4bf" : "#8a6a38");
    petals.setColorAt(index, stitchColor);
  }
  petals.instanceMatrix.needsUpdate = true;
  if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
  group.add(petals);

  const cornerSize = direction === "kashan" ? 4.6 : 3.6;
  const corners = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(starShape(THREE, 8, cornerSize, cornerSize * 0.46, Math.PI / 8)),
    materials.gold,
    4
  );
  const cx = CARPET_WIDTH / 2 - CARPET_BORDER - 7;
  const cz = CARPET_HEIGHT / 2 - CARPET_BORDER - 7;
  const cornerPositions: Array<[number, number]> = [
    [-cx, -cz],
    [cx, -cz],
    [-cx, cz],
    [cx, cz]
  ];
  cornerPositions.forEach(([x, z], index) => {
    dummy.position.set(x, y + 0.004, z);
    dummy.quaternion.copy(flat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    corners.setMatrixAt(index, dummy.matrix);
  });
  corners.instanceMatrix.needsUpdate = true;
  group.add(corners);

  // A restrained silk pulse on the medallion's turquoise inlay.
  animations.push((time) => {
    materials.turquoise.emissiveIntensity = 1.05 + Math.sin(time * 0.8) * 0.12;
  });
  void palette;
}

/* ------------------------------------------------------------------------- */
/* Border ornament field                                                      */
/* ------------------------------------------------------------------------- */

function addBorderOrnaments(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  direction: ArtDirection,
  palette: Palette,
  materials: CarpetMaterials,
  carpet: CarpetBuild
) {
  const y = CARPET_SURFACE + 0.03;
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const positions: Array<[number, number]> = [];
  const edgeX = CARPET_WIDTH / 2 - CARPET_BORDER / 2;
  const edgeZ = CARPET_HEIGHT / 2 - CARPET_BORDER / 2;
  const spacing = direction === "tabriz" ? 7.2 : direction === "isfahan" ? 11.5 : 9.2;

  for (let x = -edgeX + 10; x <= edgeX - 10; x += spacing) {
    positions.push([x, -edgeZ], [x, edgeZ]);
  }
  for (let z = -edgeZ + 10; z <= edgeZ - 10; z += spacing) {
    positions.push([-edgeX, z], [edgeX, z]);
  }

  const starPoints = direction === "isfahan" ? 6 : 8;
  const starRadius = direction === "kashan" ? 2.1 : direction === "isfahan" ? 1.25 : 1.5;
  const stars = new THREE.InstancedMesh(
    new THREE.ShapeGeometry(starShape(THREE, starPoints, starRadius, starRadius * 0.44, Math.PI / 8)),
    materials.gold,
    positions.length
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  positions.forEach(([x, z], index) => {
    dummy.position.set(x, y, z);
    dummy.quaternion.copy(flat);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    stars.setMatrixAt(index, dummy.matrix);
    color.set(index % 7 === 0 ? palette.turquoise : index % 3 === 0 ? palette.ivory : palette.gold);
    stars.setColorAt(index, color);
  });
  stars.instanceMatrix.needsUpdate = true;
  if (stars.instanceColor) stars.instanceColor.needsUpdate = true;
  group.add(stars);
  carpet.starCount += positions.length;

  if (direction !== "isfahan") {
    const diamonds = new THREE.InstancedMesh(
      new THREE.ShapeGeometry(starShape(THREE, 4, starRadius * 0.42, starRadius * 0.2, 0)),
      materials.turquoise,
      positions.length
    );
    positions.forEach(([x, z], index) => {
      dummy.position.set(x + spacing / 2, y + 0.004, z);
      dummy.quaternion.copy(flat);
      dummy.scale.setScalar(0.8);
      dummy.updateMatrix();
      diamonds.setMatrixAt(index, dummy.matrix);
    });
    diamonds.instanceMatrix.needsUpdate = true;
    group.add(diamonds);
    carpet.starCount += positions.length;
  }
}

/* ------------------------------------------------------------------------- */
/* Canonical region rings                                                     */
/* ------------------------------------------------------------------------- */

function addRegionRings(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  materials: CarpetMaterials
) {
  const rings = [12, 21, 30, 40];
  rings.forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius - 0.13, radius + 0.13, 160),
      index === 0 ? materials.turquoiseGlow : materials.ivory
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = CARPET_SURFACE + 0.02;
    group.add(ring);
  });
}

/* ------------------------------------------------------------------------- */
/* Region labels                                                              */
/* ------------------------------------------------------------------------- */

function addRegionLabels(
  THREE: typeof ThreeNS,
  group: ThreeNS.Group,
  labels: Record<string, string>
) {
  const positions: Record<string, [number, number, number]> = {
    TOPIC: [0, 2.6, -5],
    PAPER: [-47, 1.9, -15],
    FINDING: [48, 1.9, -13],
    REPORT: [-49, 1.9, 20],
    TASK: [50, 1.9, 22]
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
    context.font = "600 26px Inter, Segoe UI, sans-serif";
    context.fillStyle = "rgba(255,248,232,0.9)";
    context.fillText(text.toUpperCase(), 256, 42);
    context.strokeStyle = "rgba(212,175,106,0.65)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(204, 72);
    context.lineTo(308, 72);
    context.stroke();
    context.fillStyle = "rgba(45,212,191,0.9)";
    context.save();
    context.translate(256, 84);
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
      opacity: 0.88,
      toneMapped: false
    })
  );
  sprite.scale.set(26, 5.7, 1);
  return sprite;
}

/* ------------------------------------------------------------------------- */
/* Lighting                                                                   */
/* ------------------------------------------------------------------------- */

function addLighting(THREE: typeof ThreeNS, group: ThreeNS.Group) {
  group.add(new THREE.HemisphereLight(0xbcd6ff, 0x06070d, 1.15));

  const key = new THREE.DirectionalLight(0xffe6bd, 2.0);
  key.position.set(64, 118, 52);
  group.add(key);

  const fill = new THREE.DirectionalLight(0x4f7fd8, 0.7);
  fill.position.set(-84, 54, -48);
  group.add(fill);

  const silk = new THREE.PointLight(0x2dd4bf, 45, 106, 1.7);
  silk.position.set(0, 18, 0);
  group.add(silk);
}

/* ------------------------------------------------------------------------- */
/* Procedural carpet texture                                                  */
/* ------------------------------------------------------------------------- */

function makeCarpetTexture(
  THREE: typeof ThreeNS,
  direction: ArtDirection,
  quality: EffectiveQuality
): CarpetBuild {
  const width = quality === "low" ? 1536 : 2048;
  const height = Math.round((width * CARPET_HEIGHT) / CARPET_WIDTH);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  const palette = PALETTES[direction];
  let starCount = 0;
  if (context) {
    const cx = width / 2;
    const cy = height / 2;
    const border = Math.round((CARPET_BORDER / CARPET_WIDTH) * width);

    context.fillStyle = palette.ground;
    context.fillRect(0, 0, width, height);

    // Outer silk selvedge.
    context.strokeStyle = palette.gold;
    context.lineWidth = Math.max(3, width * 0.006);
    context.strokeRect(width * 0.012, height * 0.014, width * 0.976, height * 0.972);
    context.strokeStyle = palette.ivory;
    context.lineWidth = Math.max(1, width * 0.0018);
    context.strokeRect(width * 0.022, height * 0.026, width * 0.956, height * 0.948);

    drawBorder(context, direction, palette, width, height, border);

    // Field ground with a subtle central lift.
    const fieldGradient = context.createRadialGradient(
      cx,
      cy,
      width * 0.05,
      cx,
      cy,
      width * 0.7
    );
    fieldGradient.addColorStop(0, palette.field);
    fieldGradient.addColorStop(0.72, palette.field);
    fieldGradient.addColorStop(1, palette.fieldEdge);
    context.fillStyle = fieldGradient;
    context.fillRect(border, border, width - border * 2, height - border * 2);

    drawLachak(context, direction, palette, width, height, border);
    drawField(context, direction, palette, width, height, border);
    context.save();
    context.globalAlpha = 0.82;
    drawMedallionTexture(context, direction, palette, width, height);
    context.restore();

    // Inner guard.
    context.strokeStyle = palette.gold;
    context.lineWidth = Math.max(2, width * 0.0025);
    context.strokeRect(border - 3, border - 3, width - border * 2 + 6, height - border * 2 + 6);

    drawWeave(context, width, height);
    starCount = direction === "tabriz" ? 24 : direction === "isfahan" ? 16 : 20;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  const bump = makeBumpTexture(THREE, canvas, quality);
  return {
    texture,
    bump,
    medallionRadius: direction === "isfahan" ? 25 : direction === "kashan" ? 29 : 31,
    starCount
  };
}

function makeBumpTexture(
  THREE: typeof ThreeNS,
  source: HTMLCanvasElement,
  quality: EffectiveQuality
): ThreeNS.CanvasTexture {
  const width = quality === "low" ? 512 : 1024;
  const height = Math.round((width * CARPET_HEIGHT) / CARPET_WIDTH);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) {
    context.drawImage(source, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    for (let index = 0; index < data.length; index += 4) {
      const red = data[index] ?? 0;
      const green = data[index + 1] ?? 0;
      const blue = data[index + 2] ?? 0;
      const luminance = red * 0.3 + green * 0.59 + blue * 0.11;
      const lift = Math.min(255, 24 + luminance * 0.9);
      data[index] = lift;
      data[index + 1] = lift;
      data[index + 2] = lift;
    }
    context.putImageData(image, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/* ------------------------------------------------------------------------- */
/* Canvas ornament drawing                                                    */
/* ------------------------------------------------------------------------- */

function drawBorder(
  ctx: CanvasRenderingContext2D,
  direction: ArtDirection,
  palette: Palette,
  width: number,
  height: number,
  border: number
) {
  const outer = width * 0.026;
  const inner = border - width * 0.012;
  const bandWidth = inner - outer;

  ctx.fillStyle = palette.border;
  ctx.fillRect(outer, outer, width - outer * 2, bandWidth);
  ctx.fillRect(outer, height - inner, width - outer * 2, bandWidth);
  ctx.fillRect(outer, outer, bandWidth, height - outer * 2);
  ctx.fillRect(width - inner, outer, bandWidth, height - outer * 2);

  ctx.fillStyle = palette.borderAlt;
  const innerBand = bandWidth * (direction === "kashan" ? 0.5 : 0.38);
  ctx.fillRect(outer + bandWidth * 0.28, outer + bandWidth * 0.03, width - (outer + bandWidth * 0.28) * 2, innerBand);
  ctx.fillRect(outer + bandWidth * 0.28, height - outer - bandWidth * 0.03 - innerBand, width - (outer + bandWidth * 0.28) * 2, innerBand);
  ctx.fillRect(outer + bandWidth * 0.03, outer + bandWidth * 0.28, innerBand, height - (outer + bandWidth * 0.28) * 2);
  ctx.fillRect(width - outer - bandWidth * 0.03 - innerBand, outer + bandWidth * 0.28, innerBand, height - (outer + bandWidth * 0.28) * 2);

  const center = outer + bandWidth * 0.5;
  const count = direction === "tabriz" ? 19 : direction === "isfahan" ? 13 : 15;
  const radius = direction === "kashan" ? bandWidth * 0.26 : bandWidth * 0.22;
  const step = (width - center * 2) / count;

  for (let index = 0; index <= count; index += 1) {
    const x = center + step * index;
    drawStar(ctx, x, center, direction === "isfahan" ? 6 : 8, radius, radius * 0.44, Math.PI / 8, palette.gold, palette.ivory, 1.4);
    drawStar(ctx, x, height - center, direction === "isfahan" ? 6 : 8, radius, radius * 0.44, Math.PI / 8, palette.gold, palette.ivory, 1.4);
  }
  const vcount = direction === "tabriz" ? 15 : 10;
  const vstep = (height - center * 2) / vcount;
  for (let index = 0; index <= vcount; index += 1) {
    const z = center + vstep * index;
    drawStar(ctx, center, z, 8, radius, radius * 0.44, Math.PI / 8, palette.gold, palette.ivory, 1.4);
    drawStar(ctx, width - center, z, 8, radius, radius * 0.44, Math.PI / 8, palette.gold, palette.ivory, 1.4);
  }

  // Corner knots.
  const knots: Array<[number, number]> = [
    [center, center],
    [width - center, center],
    [center, height - center],
    [width - center, height - center]
  ];
  for (const [x, y] of knots) {
    ctx.fillStyle = palette.borderAlt;
    ctx.fillRect(x - radius * 1.8, y - radius * 1.8, radius * 3.6, radius * 3.6);
    drawStar(ctx, x, y, 8, radius * 1.8, radius * 0.75, Math.PI / 8, palette.gold, palette.ivory, 2);
  }

  if (direction === "isfahan") {
    // Flowing vine in the main ivory band.
    ctx.save();
    ctx.strokeStyle = palette.ivory;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1.2, width * 0.0015);
    for (let index = 0; index < count * 2; index += 1) {
      const x = center + (index / (count * 2)) * (width - center * 2);
      const wave = Math.sin((index / (count * 2)) * Math.PI * 8) * bandWidth * 0.12;
      ctx.beginPath();
      ctx.arc(x, center + wave, bandWidth * 0.08, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (direction === "kashan") {
    // Bold crimson guard.
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = Math.max(2, width * 0.002);
    ctx.strokeRect(outer + bandWidth * 0.07, outer + bandWidth * 0.07, width - (outer + bandWidth * 0.07) * 2, bandWidth * 0.86);
    ctx.strokeRect(outer + bandWidth * 0.07, height - outer - bandWidth * 0.93, width - (outer + bandWidth * 0.07) * 2, bandWidth * 0.86);
    ctx.globalAlpha = 1;
  }
}

function drawLachak(
  ctx: CanvasRenderingContext2D,
  direction: ArtDirection,
  palette: Palette,
  width: number,
  height: number,
  border: number
) {
  const size = direction === "kashan" ? width * 0.17 : direction === "isfahan" ? width * 0.13 : width * 0.155;
  const inset = border + width * 0.035;
  const corners: Array<[number, number, number]> = [
    [inset, inset, 0],
    [width - inset, inset, Math.PI / 2],
    [width - inset, height - inset, Math.PI],
    [inset, height - inset, -Math.PI / 2]
  ];
  for (const [x, y, angle] of corners) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.9;

    ctx.fillStyle = palette.medallion;
    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = Math.max(1.5, width * 0.002);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.14, size * 0.78, size, size * 0.96);
    ctx.lineTo(size * 0.92, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (let petal = 0; petal < 5; petal += 1) {
      const t = (petal + 0.5) / 5;
      const px = size * (0.25 + t * 0.62);
      const py = size * (0.12 + t * 0.1);
      drawPetal(ctx, px, py, size * 0.1, size * 0.045, -0.35 + t * 0.25, palette.medallion, palette.gold);
    }
    drawStar(ctx, size * 0.28, size * 0.22, 8, size * 0.14, size * 0.055, Math.PI / 8, palette.turquoise, palette.gold, 1.2);
    ctx.strokeStyle = palette.turquoise;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.72, 0, Math.PI / 2.2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawField(
  ctx: CanvasRenderingContext2D,
  direction: ArtDirection,
  palette: Palette,
  width: number,
  height: number,
  border: number
) {
  const cx = width / 2;
  const cy = height / 2;
  ctx.save();
  ctx.translate(cx, cy);

  if (direction === "tabriz") {
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = Math.max(1, width * 0.0013);
    for (const scale of [1, -1]) {
      for (const flip of [1, -1]) {
        ctx.save();
        ctx.scale(scale, flip);
        for (let vine = 0; vine < 4; vine += 1) {
          const offset = width * (0.1 + vine * 0.075);
          ctx.beginPath();
          ctx.moveTo(width * 0.06, offset * 0.4);
          ctx.bezierCurveTo(width * 0.22, -offset, width * 0.42, offset * 1.2, width * 0.5, -offset * 0.7);
          ctx.stroke();
          for (let leaf = 0; leaf < 6; leaf += 1) {
            const t = (leaf + 1) / 7;
            const x = width * (0.06 + 0.44 * t);
            const y = offset * (0.4 - Math.sin(t * Math.PI * 1.4) * 1.1);
            drawFloret(ctx, x, y, width * 0.009, palette.ivory, palette.gold);
          }
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    // Quiet geometric under-weave.
    ctx.globalAlpha = 0.09;
    ctx.strokeStyle = palette.turquoise;
    for (let ring = 0; ring < 7; ring += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, width * (0.24 + ring * 0.052), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (direction === "isfahan") {
    ctx.globalAlpha = 0.58;
    for (const mirror of [1, -1]) {
      ctx.save();
      ctx.scale(mirror, 1);
      for (let scroll = 0; scroll < 4; scroll += 1) {
        const lift = width * (0.09 + scroll * 0.048);
        ctx.strokeStyle = scroll % 2 === 0 ? palette.ivory : palette.gold;
        ctx.lineWidth = Math.max(1.4, width * 0.0016);
        ctx.beginPath();
        ctx.moveTo(width * 0.07, lift * 0.3);
        ctx.bezierCurveTo(width * 0.2, -lift * 1.3, width * 0.4, lift * 1.5, width * 0.52, -lift * 0.2);
        ctx.stroke();
        for (let leaf = 0; leaf < 5; leaf += 1) {
          const t = (leaf + 0.5) / 5;
          const x = width * (0.1 + t * 0.4);
          const y = lift * (0.3 + Math.sin(t * Math.PI * 1.6) * 1.2);
          drawPetal(ctx, x, y, width * 0.014, width * 0.006, -0.8 + t * 1.4, palette.medallion, palette.gold);
        }
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalAlpha = 0.11;
    ctx.fillStyle = palette.turquoise;
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * Math.PI * 2;
      const radius = width * (0.27 + (index % 3) * 0.05);
      drawFloret(ctx, Math.cos(angle) * radius, Math.sin(angle) * radius, width * 0.008, palette.turquoise, palette.ivory);
    }
    ctx.globalAlpha = 1;
  } else {
    // Kashan: bold interlaced girih lattice.
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = palette.turquoise;
    ctx.lineWidth = Math.max(1.2, width * 0.0013);
    const step = width * 0.082;
    for (let x = -width * 0.5; x <= width * 0.5; x += step) {
      for (let y = -height * 0.5; y <= height * 0.5; y += step) {
        const r = step * 0.42;
        ctx.beginPath();
        for (let point = 0; point < 8; point += 1) {
          const angle = (point / 8) * Math.PI * 2 + Math.PI / 8;
          const px = x + Math.cos(angle) * r;
          const py = y + Math.sin(angle) * r;
          if (point === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 0.32;
    ctx.strokeStyle = palette.gold;
    for (let radius = width * 0.2; radius < width * 0.52; radius += width * 0.07) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawFieldBoteh(ctx, direction, palette, width, height);
  ctx.restore();
  void border;
}

function drawFieldBoteh(
  ctx: CanvasRenderingContext2D,
  direction: ArtDirection,
  palette: Palette,
  width: number,
  height: number
) {
  const size =
    direction === "isfahan" ? width * 0.07 : direction === "kashan" ? width * 0.058 : width * 0.05;
  const positions: Array<[number, number, number]> = [
    [-width * 0.25, -height * 0.2, -0.18],
    [width * 0.25, -height * 0.2, 0.18],
    [-width * 0.25, height * 0.2, Math.PI + 0.18],
    [width * 0.25, height * 0.2, Math.PI - 0.18]
  ];
  for (const [x, y, rotation] of positions) {
    drawBoteh(ctx, x, y, size, rotation, palette, direction);
  }
}

function drawBoteh(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  rotation: number,
  palette: Palette,
  direction: ArtDirection
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.globalAlpha = direction === "isfahan" ? 0.82 : 0.72;

  ctx.beginPath();
  ctx.moveTo(0, size * 0.62);
  ctx.bezierCurveTo(size * 0.64, size * 0.3, size * 0.6, -size * 0.36, size * 0.12, -size * 0.66);
  ctx.bezierCurveTo(-size * 0.4, -size * 0.56, -size * 0.66, size * 0.12, 0, size * 0.62);
  ctx.closePath();
  ctx.fillStyle = palette.medallion;
  ctx.fill();
  ctx.strokeStyle = palette.gold;
  ctx.lineWidth = Math.max(1.5, size * 0.025);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, size * 0.46);
  ctx.bezierCurveTo(size * 0.48, size * 0.22, size * 0.44, -size * 0.28, size * 0.08, -size * 0.5);
  ctx.strokeStyle = palette.ivory;
  ctx.globalAlpha *= 0.62;
  ctx.lineWidth = Math.max(1, size * 0.018);
  ctx.stroke();
  ctx.globalAlpha = direction === "isfahan" ? 0.82 : 0.72;

  drawFloret(ctx, 0, -size * 0.08, size * 0.2, palette.turquoise, palette.gold);
  drawPetal(ctx, 0, size * 0.22, size * 0.1, size * 0.22, 0, palette.gold, palette.ivory);

  ctx.beginPath();
  ctx.moveTo(0, size * 0.62);
  ctx.bezierCurveTo(size * 0.1, size * 0.86, size * 0.34, size * 0.76, size * 0.28, size * 0.52);
  ctx.strokeStyle = palette.gold;
  ctx.lineWidth = Math.max(1.2, size * 0.02);
  ctx.stroke();
  ctx.restore();
}

function drawMedallionTexture(
  ctx: CanvasRenderingContext2D,
  direction: ArtDirection,
  palette: Palette,
  width: number,
  height: number
) {
  const cx = width / 2;
  const cy = height / 2;
  const scale = width / 2048;

  if (direction === "tabriz") {
    drawScallop(ctx, cx, cy, 438 * scale, 32, palette.medallion, palette.gold, 3);
    drawStar(ctx, cx, cy, 16, 390 * scale, 238 * scale, Math.PI / 16, palette.gold, palette.ivory, 2.5);
    drawStar(ctx, cx, cy, 16, 306 * scale, 206 * scale, Math.PI / 16, palette.medallion, palette.ivory, 2);
    drawRosette(ctx, cx, cy, 250 * scale, 24, palette.medallion, palette.ivory, palette.gold);
    drawStar(ctx, cx, cy, 8, 112 * scale, 56 * scale, Math.PI / 8, palette.turquoise, palette.gold, 2);
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * Math.PI * 2;
      drawPetal(
        ctx,
        cx + Math.cos(angle) * 468 * scale,
        cy + Math.sin(angle) * 468 * scale,
        44 * scale,
        20 * scale,
        angle,
        palette.medallion,
        palette.gold
      );
    }
  } else if (direction === "isfahan") {
    drawScallop(ctx, cx, cy, 336 * scale, 24, palette.medallion, palette.gold, 2.5);
    ctx.strokeStyle = palette.ivory;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 292 * scale, 0, Math.PI * 2);
    ctx.stroke();
    drawRosette(ctx, cx, cy, 222 * scale, 12, palette.medallion, palette.ivory, palette.gold);
    drawStar(ctx, cx, cy, 6, 104 * scale, 54 * scale, Math.PI / 6, palette.turquoise, palette.gold, 2);
    for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      drawPetal(ctx, 206 * scale, 0, 76 * scale, 31 * scale, 0, palette.medallion, palette.gold);
      drawPetal(ctx, 272 * scale, 0, 54 * scale, 23 * scale, 0, palette.medallion, palette.turquoise);
      ctx.restore();
    }
  } else {
    drawScallop(ctx, cx, cy, 404 * scale, 16, palette.medallion, palette.gold, 3);
    drawStar(ctx, cx, cy, 8, 372 * scale, 168 * scale, Math.PI / 8, palette.gold, palette.ivory, 3);
    drawStar(ctx, cx, cy, 8, 306 * scale, 150 * scale, Math.PI / 8, palette.medallion, palette.gold, 2);
    drawRosette(ctx, cx, cy, 188 * scale, 16, palette.ivory, palette.gold, palette.medallion);
    drawStar(ctx, cx, cy, 8, 88 * scale, 44 * scale, Math.PI / 8, palette.turquoise, palette.ivory, 2);
    for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
      drawStar(
        ctx,
        cx + Math.cos(angle) * 438 * scale,
        cy + Math.sin(angle) * 438 * scale,
        8,
        58 * scale,
        24 * scale,
        angle,
        palette.accent,
        palette.gold,
        2
      );
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Small drawing helpers                                                      */
/* ------------------------------------------------------------------------- */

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
  lineWidth: number
) {
  ctx.save();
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
  ctx.fillStyle = fill;
  ctx.fill();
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
    const bump = index % 2 === 0 ? 1 : 0.93;
    const x = cx + Math.cos(angle) * radius * bump;
    const y = cy + Math.sin(angle) * radius * bump;
    if (index === 0) ctx.moveTo(x, y);
    else {
      const prevAngle = ((index - 1) / (lobes * 2)) * Math.PI * 2;
      const mid = (prevAngle + angle) / 2;
      const ctrl = radius * 1.055;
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
  center: string
) {
  for (let index = 0; index < petals; index += 1) {
    const angle = (index / petals) * Math.PI * 2;
    drawPetal(
      ctx,
      cx + Math.cos(angle) * radius * 0.6,
      cy + Math.sin(angle) * radius * 0.6,
      radius * 0.32,
      radius * 0.13,
      angle,
      fill,
      stroke
    );
  }
  ctx.save();
  ctx.fillStyle = center;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.46, 0, Math.PI * 2);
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
  stroke: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawFloret(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  fill: string,
  stroke: string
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
      stroke
    );
  }
  ctx.save();
  ctx.fillStyle = stroke;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawWeave(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();
  ctx.globalAlpha = 0.045;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1;
  for (let y = 0; y < height; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  for (let x = 0; x < width; x += 3) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.035;
  ctx.strokeStyle = "#000000";
  for (let y = 1; y < height; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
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

function makeSoftDisc(THREE: typeof ThreeNS): ThreeNS.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, "rgba(255,255,255,0.9)");
    gradient.addColorStop(0.45, "rgba(255,255,255,0.38)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

// The ShapeGeometry helper needs an actual THREE.Shape instance, which is only
// available inside the environment build. We defer construction through this
// tiny import-free bridge so the helper signatures stay readable.
function ThreeShapeImport(): ThreeNS.Shape {
  const candidate = (globalThis as { __THREE_SHAPE__?: new () => ThreeNS.Shape }).__THREE_SHAPE__;
  if (!candidate) {
    throw new Error("THREE.Shape is not available");
  }
  return new candidate();
}
