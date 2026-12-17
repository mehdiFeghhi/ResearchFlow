"use client";

import { useEffect, useRef, useState } from "react";
import type * as ThreeNS from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import type { Line2 as Line2Impl } from "three/examples/jsm/lines/Line2.js";
import type { LineGeometry as LineGeometryImpl } from "three/examples/jsm/lines/LineGeometry.js";
import type { LineMaterial as LineMaterialImpl } from "three/examples/jsm/lines/LineMaterial.js";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import {
  ALL_RELATIONSHIP_TYPES,
  RELATIONSHIP_STYLE,
  hashStringToUnit,
  type GalaxyCameraCommand,
  type GalaxyCameraState,
  type GalaxyPosition
} from "@/lib/galaxy/model";
import {
  GALAXY_CAMERA,
  computeFocusCamera,
  computeOverviewCamera,
  computeRestoreCamera,
  computeZoomCamera
} from "./galaxy-camera";
import {
  applyGalaxyLightTheme,
  applyGalaxyStarTheme,
  createGalaxyLights,
  createGalaxySkyTexture,
  createGalaxyStarLayers,
  type GalaxyStarLayers
} from "./galaxy-environment";
import { galaxyTheme } from "./galaxy-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import type { ResolvedTheme } from "@/lib/theme";
import {
  DOCUMENT_GEOMETRY,
  DOCUMENT_PALETTE,
  createDocumentResources,
  documentEmphasisScale,
  documentOpenTarget,
  documentOrientationSeed,
  documentScale,
  edgeAttachmentOffset,
  labelLayoutForTitle,
  makeGlyphTexture,
  makeLabelTexture,
  makeTitleLeafTexture,
  placeLabelRects,
  rankLabelCandidates,
  relationshipDash,
  type DocumentResources
} from "./galaxy-paper";

type NodeObject = {
  readonly id: string;
  readonly group: ThreeNS.Group;
  readonly hinge: ThreeNS.Group;
  readonly frame: ThreeNS.LineSegments;
  readonly label: ThreeNS.Sprite;
  readonly labelMaterial: ThreeNS.SpriteMaterial;
  labelTexture: ThreeNS.CanvasTexture;
  readonly labelTitle: string;
  readonly labelAccent: string;
  readonly labelAspect: number;
  readonly labelBaseWidthPx: number;
  readonly baseScale: number;
  openAmount: number;
  emphasis: number;
  lift: number;
  readonly yawOffset: number;
  readonly pitch: number;
  readonly roll: number;
  readonly position: ThreeNS.Vector3;
};

type EdgeObject = {
  readonly edge: GalaxyEdgeDto;
  readonly line: Line2Impl;
  readonly geometry: LineGeometryImpl;
  readonly material: LineMaterialImpl;
  readonly glyph: ThreeNS.Sprite;
  readonly arrowIndex: number | null;
};

type ArrowEntry = {
  readonly edge: EdgeObject;
  readonly position: ThreeNS.Vector3;
  readonly quaternion: ThreeNS.Quaternion;
  readonly baseScale: number;
};

type CameraAnimation = {
  readonly startedAt: number;
  readonly duration: number;
  readonly fromPosition: ThreeNS.Vector3;
  readonly toPosition: ThreeNS.Vector3;
  readonly fromTarget: ThreeNS.Vector3;
  readonly toTarget: ThreeNS.Vector3;
};

type LineCtors = {
  readonly Line2: typeof Line2Impl;
  readonly LineGeometry: typeof LineGeometryImpl;
  readonly LineMaterial: typeof LineMaterialImpl;
};

type Engine = {
  readonly three: typeof ThreeNS;
  readonly line: LineCtors;
  readonly renderer: ThreeNS.WebGLRenderer;
  readonly scene: ThreeNS.Scene;
  readonly camera: ThreeNS.PerspectiveCamera;
  readonly controls: OrbitControlsImpl;
  readonly nodeGroup: ThreeNS.Group;
  readonly edgeGroup: ThreeNS.Group;
  readonly labelGroup: ThreeNS.Group;
  readonly nodes: Map<string, NodeObject>;
  readonly edges: EdgeObject[];
  pickMeshes: ThreeNS.Mesh[];
  arrows: ThreeNS.InstancedMesh | null;
  arrowEntries: ArrowEntry[];
  readonly raycaster: ThreeNS.Raycaster;
  readonly pointer: ThreeNS.Vector2;
  animation: CameraAnimation | null;
  resources: DocumentResources | null;
  readonly glyphTextures: Map<string, ThreeNS.CanvasTexture>;
  readonly glyphMaterials: Map<string, ThreeNS.SpriteMaterial>;
  skyTexture: ThreeNS.CanvasTexture;
  readonly starLayers: GalaxyStarLayers;
  readonly lights: ThreeNS.Light[];
  theme: ResolvedTheme;
  fitFactor: number;
  readonly software: boolean;
  readonly quality: "low" | "balanced";
  active: boolean;
  visible: boolean;
  disposed: boolean;
  raf: number;
  elapsed: number;
  lastHover: string | null;
  nodeList: readonly GalaxyPaperDto[];
  edgeList: readonly GalaxyEdgeDto[];
  positionMap: ReadonlyMap<string, GalaxyPosition>;
  viewWidth: number;
  viewHeight: number;
  cleanup?: () => void;
};

function probeSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ??
      canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info
      ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen/i.test(name);
  } catch {
    return false;
  }
}

function detectSoftwareRenderer(renderer: ThreeNS.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = info
      ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen/i.test(name);
  } catch {
    return false;
  }
}

function curvePoint(
  start: ThreeNS.Vector3,
  control: ThreeNS.Vector3,
  end: ThreeNS.Vector3,
  t: number,
  output: ThreeNS.Vector3
): ThreeNS.Vector3 {
  const oneMinus = 1 - t;
  return output
    .copy(start)
    .multiplyScalar(oneMinus * oneMinus)
    .addScaledVector(control, 2 * oneMinus * t)
    .addScaledVector(end, t * t);
}

function computeDepths(
  focalId: string,
  edges: readonly GalaxyEdgeDto[],
  nodeIds: ReadonlySet<string>
): Map<string, number> {
  const depths = new Map<string, number>();
  if (!focalId) return depths;
  depths.set(focalId, 0);
  let frontier = [focalId];
  for (let depth = 1; depth <= 8 && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    const frontierSet = new Set(frontier);
    for (const edge of edges) {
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
    frontier = next;
  }
  return depths;
}

export function GalaxyCanvas({
  nodes,
  edges,
  positions,
  focalId,
  selectedId,
  hoveredId,
  reducedMotion,
  cameraCommand,
  onSelect,
  onHover,
  onWebGLUnavailable,
  onCameraState
}: {
  nodes: readonly GalaxyPaperDto[];
  edges: readonly GalaxyEdgeDto[];
  positions: ReadonlyMap<string, GalaxyPosition>;
  focalId: string;
  selectedId: string | null;
  hoveredId: string | null;
  reducedMotion: boolean;
  cameraCommand: GalaxyCameraCommand | null;
  onSelect: (paperId: string | null) => void;
  onHover: (paperId: string | null) => void;
  onWebGLUnavailable: () => void;
  onCameraState: (state: GalaxyCameraState) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const resolvedTheme = useResolvedTheme();
  const themeRef = useRef<ResolvedTheme>(resolvedTheme);
  themeRef.current = resolvedTheme;
  const [engineTick, setEngineTick] = useState(0);
  const callbacksRef = useRef({ onSelect, onHover, onCameraState, onWebGLUnavailable });
  callbacksRef.current = { onSelect, onHover, onCameraState, onWebGLUnavailable };
  const stateRef = useRef({ focalId, selectedId, hoveredId, reducedMotion });
  stateRef.current = { focalId, selectedId, hoveredId, reducedMotion };
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // Engine creation: dynamic import keeps Three.js out of the initial SSR bundle.
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    void (async () => {
      try {
        const [THREE, { OrbitControls }, { Line2 }, { LineGeometry }, { LineMaterial }] =
          await Promise.all([
            import("three"),
            import("three/examples/jsm/controls/OrbitControls.js"),
            import("three/examples/jsm/lines/Line2.js"),
            import("three/examples/jsm/lines/LineGeometry.js"),
            import("three/examples/jsm/lines/LineMaterial.js")
          ]);
        if (cancelled) return;

        let renderer: ThreeNS.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: !probeSoftwareWebGL(),
            alpha: false,
            powerPreference: "high-performance"
          });
        } catch {
          callbacksRef.current.onWebGLUnavailable();
          return;
        }
        const software = detectSoftwareRenderer(renderer);
        const quality: "low" | "balanced" = software ? "low" : "balanced";
        const initialTheme = themeRef.current;
        const initialPalette = galaxyTheme(initialTheme);
        renderer.setPixelRatio(
          Math.min(window.devicePixelRatio || 1, quality === "low" ? 1 : 1.75)
        );
        renderer.setClearColor(initialPalette.clearColor, 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = initialPalette.exposure;

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(initialPalette.fogColor, initialPalette.fogDensity);
        const skyTexture = createGalaxySkyTexture(THREE, quality, initialPalette);
        scene.background = skyTexture;

        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);
        const camera = new THREE.PerspectiveCamera(
          GALAXY_CAMERA.fov,
          width / height,
          GALAXY_CAMERA.near,
          GALAXY_CAMERA.far
        );
        const overview = computeOverviewCamera(width / height);
        camera.position.set(...overview.position);

        const controls = new OrbitControls(camera, canvas);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.rotateSpeed = 0.5;
        controls.panSpeed = 0.7;
        controls.zoomSpeed = 0.75;
        controls.minDistance = GALAXY_CAMERA.minDistance;
        controls.maxDistance = GALAXY_CAMERA.maxDistance;
        controls.target.set(...overview.target);

        const lights = createGalaxyLights(THREE, scene, initialPalette);
        const starLayers = createGalaxyStarLayers(THREE, quality, initialPalette);
        scene.add(starLayers.group);

        const nodeGroup = new THREE.Group();
        const edgeGroup = new THREE.Group();
        const labelGroup = new THREE.Group();
        scene.add(edgeGroup);
        scene.add(nodeGroup);
        scene.add(labelGroup);

        const glyphTextures = new Map<string, ThreeNS.CanvasTexture>();
        const glyphMaterials = new Map<string, ThreeNS.SpriteMaterial>();
        for (const type of ALL_RELATIONSHIP_TYPES) {
          const style = RELATIONSHIP_STYLE[type];
          const texture = makeGlyphTexture(THREE, style.glyph, initialPalette.glyphPlate);
          glyphTextures.set(type, texture);
          glyphMaterials.set(
            type,
            new THREE.SpriteMaterial({
              map: texture,
              color: initialPalette.relationshipColors[type],
              transparent: true,
              opacity: 0.92,
              depthTest: false,
              depthWrite: false,
              toneMapped: false
            })
          );
        }

        const engine: Engine = {
          three: THREE,
          line: { Line2, LineGeometry, LineMaterial },
          renderer,
          scene,
          camera,
          controls,
          nodeGroup,
          edgeGroup,
          labelGroup,
          nodes: new Map(),
          edges: [],
          pickMeshes: [],
          arrows: null,
          arrowEntries: [],
          raycaster: new THREE.Raycaster(),
          pointer: new THREE.Vector2(),
          animation: null,
          resources: null,
          glyphTextures,
          glyphMaterials,
          skyTexture,
          starLayers,
          lights,
          theme: initialTheme,
          fitFactor: overview.fitFactor,
          software,
          quality,
          active: !document.hidden,
          visible: true,
          disposed: false,
          raf: 0,
          elapsed: 0,
          lastHover: null,
          nodeList: [],
          edgeList: [],
          positionMap: new Map(),
          viewWidth: width,
          viewHeight: height
        };
        engineRef.current = engine;
        setEngineTick((value) => value + 1);

        const emitCameraState = () => {
          callbacksRef.current.onCameraState({
            position: [camera.position.x, camera.position.y, camera.position.z],
            target: [controls.target.x, controls.target.y, controls.target.z]
          });
        };

        const resize = () => {
          if (engine.disposed) return;
          const nextWidth = Math.max(1, container.clientWidth);
          const nextHeight = Math.max(1, container.clientHeight);
          engine.viewWidth = nextWidth;
          engine.viewHeight = nextHeight;
          renderer.setSize(nextWidth, nextHeight, false);
          camera.aspect = nextWidth / nextHeight;
          camera.updateProjectionMatrix();
          engine.fitFactor = computeOverviewCamera(nextWidth / nextHeight).fitFactor;
          renderer.setPixelRatio(
            Math.min(window.devicePixelRatio || 1, quality === "low" ? 1 : 1.75)
          );
          for (const edge of engine.edges) {
            edge.material.resolution.set(nextWidth, nextHeight);
          }
        };
        resize();
        const observer =
          typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        observer?.observe(container);
        window.addEventListener("resize", resize);

        controls.addEventListener("end", emitCameraState);
        emitCameraState();

        const updatePointer = (event: PointerEvent) => {
          const rect = canvas.getBoundingClientRect();
          engine.pointer.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
          engine.pointer.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
        };
        const pickNode = (): string | null => {
          engine.raycaster.setFromCamera(engine.pointer, camera);
          const hits = engine.raycaster.intersectObjects(engine.pickMeshes, false);
          const paperId = hits[0]?.object?.userData?.paperId;
          return typeof paperId === "string" ? paperId : null;
        };
        const onPointerMove = (event: PointerEvent) => {
          updatePointer(event);
          const hit = pickNode();
          canvas.style.cursor = hit ? "pointer" : "grab";
          if (engine.lastHover !== hit) {
            engine.lastHover = hit;
            callbacksRef.current.onHover(hit);
          }
        };
        const onPointerLeave = () => {
          if (engine.lastHover !== null) {
            engine.lastHover = null;
            callbacksRef.current.onHover(null);
          }
        };
        const onPointerDown = (event: PointerEvent) => {
          pointerDownRef.current = { x: event.clientX, y: event.clientY };
        };
        const onPointerUp = (event: PointerEvent) => {
          const down = pointerDownRef.current;
          pointerDownRef.current = null;
          if (!down) return;
          if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
          updatePointer(event);
          callbacksRef.current.onSelect(pickNode());
        };
        const onContextLost = (event: Event) => {
          event.preventDefault();
          callbacksRef.current.onWebGLUnavailable();
        };
        canvas.addEventListener("pointermove", onPointerMove);
        canvas.addEventListener("pointerleave", onPointerLeave);
        canvas.addEventListener("pointerdown", onPointerDown);
        canvas.addEventListener("pointerup", onPointerUp);
        canvas.addEventListener("webglcontextlost", onContextLost);

        const onVisibility = () => {
          engine.active = !document.hidden;
          ensureLoop();
        };
        document.addEventListener("visibilitychange", onVisibility);
        const intersectionObserver =
          typeof IntersectionObserver !== "undefined"
            ? new IntersectionObserver(
                (entries) => {
                  engine.visible = entries.some((entry) => entry.isIntersecting);
                  ensureLoop();
                },
                { threshold: 0.02 }
              )
            : null;
        intersectionObserver?.observe(container);

        const clock = new THREE.Clock();
        const projected = new THREE.Vector3();
        const anchor = new THREE.Vector3();

        function frame() {
          if (engine.disposed) return;
          if (!engine.active || !engine.visible) {
            engine.raf = 0;
            return;
          }
          engine.raf = requestAnimationFrame(frame);
          const delta = Math.min(clock.getDelta(), 0.05);
          engine.elapsed += delta;
          const state = stateRef.current;

          if (engine.animation) {
            const animation = engine.animation;
            const elapsed = performance.now() - animation.startedAt;
            const progress =
              animation.duration <= 0 ? 1 : Math.min(1, elapsed / animation.duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            camera.position.lerpVectors(animation.fromPosition, animation.toPosition, eased);
            controls.target.lerpVectors(animation.fromTarget, animation.toTarget, eased);
            if (progress >= 1) {
              engine.animation = null;
              emitCameraState();
            }
          }

          if (!state.reducedMotion) {
            for (const layer of starLayers.layers) {
              layer.points.rotation.y += delta * layer.drift;
              layer.points.rotation.x = Math.sin(engine.elapsed * 0.02 + layer.phase) * 0.012;
            }
          }
          controls.update();

          const resources = engine.resources;
          for (const node of engine.nodes.values()) {
            const isFocal = node.id === state.focalId;
            const isSelected = node.id === state.selectedId;
            const isHovered = node.id === state.hoveredId;
            const openTarget = documentOpenTarget({ isFocal, isSelected, isHovered });
            const targetEmphasis = documentEmphasisScale({
              baseScale: node.baseScale,
              isFocal,
              isSelected,
              isHovered
            });
            const liftTarget = isSelected || isHovered ? 0.08 : isFocal ? 0.03 : 0;
            if (state.reducedMotion) {
              node.openAmount = openTarget;
              node.emphasis = targetEmphasis;
              node.lift = liftTarget;
            } else {
              const smoothing = 1 - Math.exp(-delta * 9);
              node.openAmount += (openTarget - node.openAmount) * smoothing;
              node.emphasis += (targetEmphasis - node.emphasis) * smoothing;
              node.lift += (liftTarget - node.lift) * smoothing;
            }
            node.hinge.rotation.y =
              DOCUMENT_GEOMETRY.hingeClosedAngle +
              (DOCUMENT_GEOMETRY.hingeOpenAngle - DOCUMENT_GEOMETRY.hingeClosedAngle) *
                node.openAmount;
            node.group.scale.setScalar(node.emphasis);
            node.group.position.set(
              node.position.x,
              node.position.y + node.lift,
              node.position.z
            );
            const dx = camera.position.x - node.position.x;
            const dz = camera.position.z - node.position.z;
            node.group.rotation.set(
              node.pitch,
              Math.atan2(dx, dz) + node.yawOffset,
              node.roll
            );
            const showFrame = isFocal || isSelected || isHovered;
            node.frame.visible = showFrame;
            if (showFrame && resources) {
              node.frame.material =
                isSelected || isFocal
                  ? resources.materials.focusFrame
                  : resources.materials.hoverFrame;
            }
          }

          // Scholarly label plates: priority-ranked, collision-suppressed and
          // kept at a readable screen size across overview and focus.
          if (engine.nodeList.length > 0) {
            const viewW = engine.viewWidth;
            const viewH = engine.viewHeight;
            const limit = quality === "low" ? 6 : 10;
            const ranked = rankLabelCandidates({
              nodes: engine.nodeList,
              positions: engine.positionMap,
              edges: engine.edgeList,
              focalId: state.focalId,
              selectedId: state.selectedId,
              hoveredId: state.hoveredId,
              cameraPosition: [
                camera.position.x,
                camera.position.y,
                camera.position.z
              ],
              limit
            });
            const fovRad = (camera.fov * Math.PI) / 180;
            const rects: Array<{
              id: string;
              x: number;
              y: number;
              width: number;
              height: number;
            }> = [];
            const metrics = new Map<
              string,
              { worldWidth: number; worldHeight: number; anchorY: number }
            >();
            for (const id of ranked) {
              const node = engine.nodes.get(id);
              if (!node) continue;
              const isImportant =
                id === state.selectedId || id === state.hoveredId || id === state.focalId;
              const docHalfHeight = (DOCUMENT_GEOMETRY.height / 2) * node.emphasis;
              anchor.set(
                node.position.x,
                node.position.y + node.lift + docHalfHeight + 0.12,
                node.position.z
              );
              projected.copy(anchor).project(camera);
              if (projected.z > 1 || projected.z < -1) continue;
              const screenX = (projected.x * 0.5 + 0.5) * viewW;
              const screenY = (-projected.y * 0.5 + 0.5) * viewH;
              const distance = Math.max(camera.position.distanceTo(anchor), 0.5);
              const pixelsPerWorld = viewH / (2 * distance * Math.tan(fovRad / 2));
              const desiredPx = Math.min(
                Math.max(node.labelBaseWidthPx, isImportant ? 285 : 0),
                viewW * 0.72
              );
              const labelHeightPx = desiredPx * node.labelAspect;
              const worldWidth = desiredPx / Math.max(pixelsPerWorld, 1e-4);
              const worldHeight = worldWidth * node.labelAspect;
              metrics.set(id, { worldWidth, worldHeight, anchorY: screenY });
              const rectX = screenX - desiredPx / 2;
              const rectY = screenY - labelHeightPx;
              if (
                rectX < 4 ||
                rectX + desiredPx > viewW - 4 ||
                rectY < 4 ||
                rectY + labelHeightPx > viewH - 4
              ) {
                continue;
              }
              rects.push({
                id,
                x: rectX,
                y: rectY,
                width: desiredPx,
                height: labelHeightPx
              });
            }
            const visible = new Set(placeLabelRects(rects, 6));
            for (const node of engine.nodes.values()) {
              const metric = metrics.get(node.id);
              if (!metric || !visible.has(node.id)) {
                node.label.visible = false;
                node.labelMaterial.opacity = 0;
                continue;
              }
              const isImportant =
                node.id === state.selectedId ||
                node.id === state.hoveredId ||
                node.id === state.focalId;
              const docHalfHeight = (DOCUMENT_GEOMETRY.height / 2) * node.emphasis;
              node.label.position.set(
                node.position.x,
                node.position.y + node.lift + docHalfHeight + 0.12 + metric.worldHeight / 2,
                node.position.z
              );
              node.label.scale.set(metric.worldWidth, metric.worldHeight, 1);
              node.labelMaterial.opacity = isImportant ? 0.96 : 0.84;
              node.label.visible = true;
            }
          }

          renderer.render(scene, camera);
        }

        function ensureLoop() {
          if (engine.disposed || engine.raf !== 0) return;
          if (!engine.active || !engine.visible) return;
          engine.raf = requestAnimationFrame(frame);
        }
        ensureLoop();

        engine.cleanup = () => {
          if (engine.disposed) return;
          engine.disposed = true;
          cancelAnimationFrame(engine.raf);
          engine.raf = 0;
          observer?.disconnect();
          intersectionObserver?.disconnect();
          document.removeEventListener("visibilitychange", onVisibility);
          window.removeEventListener("resize", resize);
          canvas.removeEventListener("pointermove", onPointerMove);
          canvas.removeEventListener("pointerleave", onPointerLeave);
          canvas.removeEventListener("pointerdown", onPointerDown);
          canvas.removeEventListener("pointerup", onPointerUp);
          canvas.removeEventListener("webglcontextlost", onContextLost);
          controls.removeEventListener("end", emitCameraState);
          controls.dispose();
          for (const node of engine.nodes.values()) {
            node.labelMaterial.dispose();
            node.labelTexture.dispose();
            const leaf = node.hinge.children[0] as ThreeNS.Mesh | undefined;
            const leafMaterial = leaf?.material as ThreeNS.Material | undefined;
            leafMaterial?.dispose();
          }
          for (const edge of engine.edges) {
            edge.geometry.dispose();
            edge.material.dispose();
          }
          if (engine.arrows) {
            engine.edgeGroup.remove(engine.arrows);
            (engine.arrows as unknown as { dispose?: () => void }).dispose?.();
          }
          engine.resources?.dispose();
          engine.resources = null;
          engine.nodeGroup.clear();
          engine.edgeGroup.clear();
          engine.labelGroup.clear();
          engine.nodes.clear();
          engine.edges.length = 0;
          engine.pickMeshes.length = 0;
          engine.arrowEntries.length = 0;
          engine.glyphTextures.forEach((texture) => texture.dispose());
          engine.glyphTextures.clear();
          engine.glyphMaterials.forEach((material) => material.dispose());
          engine.glyphMaterials.clear();
          engine.starLayers.dispose();
          engine.skyTexture.dispose();
          scene.background = null;
          renderer.dispose();
          renderer.forceContextLoss();
          if (engineRef.current === engine) engineRef.current = null;
        };
      } catch {
        if (!cancelled) callbacksRef.current.onWebGLUnavailable();
      }
    })();

    return () => {
      cancelled = true;
      const engine = engineRef.current;
      engine?.cleanup?.();
      engineRef.current = null;
    };
    // Engine is created once per mount; graph data updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Appearance change: update the scene environment in place (renderer,
  // sky, fog, lights, stars, glyph plates) without rebuilding the engine or
  // resetting camera position/selection/history. The graph layer rebuilds its
  // materials/textures below with the new palette.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.theme === resolvedTheme) return;
    const THREE = engine.three;
    const palette = galaxyTheme(resolvedTheme);
    engine.theme = resolvedTheme;
    engine.renderer.setClearColor(palette.clearColor, 1);
    engine.renderer.toneMappingExposure = palette.exposure;
    engine.scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);
    engine.skyTexture.dispose();
    const nextSky = createGalaxySkyTexture(THREE, engine.quality, palette);
    engine.skyTexture = nextSky;
    engine.scene.background = nextSky;
    applyGalaxyLightTheme(engine.lights, palette);
    applyGalaxyStarTheme(THREE, engine.starLayers, palette);
    for (const type of ALL_RELATIONSHIP_TYPES) {
      const previous = engine.glyphTextures.get(type);
      previous?.dispose();
      const texture = makeGlyphTexture(THREE, RELATIONSHIP_STYLE[type].glyph, palette.glyphPlate);
      engine.glyphTextures.set(type, texture);
      const material = engine.glyphMaterials.get(type);
      if (material) {
        material.map = texture;
        material.color.set(palette.relationshipColors[type]);
        material.needsUpdate = true;
      }
    }
    for (const edge of engine.edges) {
      edge.material.color.set(palette.relationshipColors[edge.edge.type]);
    }
    if (engine.resources) {
      engine.resources.materials.focusFrame.color.set(palette.frames.focus);
      engine.resources.materials.hoverFrame.color.set(palette.frames.hover);
      engine.resources.materials.arrow.color.set(palette.frames.arrow);
    }
  }, [resolvedTheme, engineTick]);

  // Graph objects update: rebuild only when the canonical graph/focal or
  // appearance changes. Camera, controls and selection live outside this layer.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const THREE = engine.three;
    const palette = galaxyTheme(resolvedTheme);
    const resources = createDocumentResources(THREE, engine.quality, resolvedTheme);

    // Dispose previous build.
    for (const node of engine.nodes.values()) {
      const leaf = node.hinge.children[0] as ThreeNS.Mesh | undefined;
      (leaf?.material as ThreeNS.Material | undefined)?.dispose();
      node.labelMaterial.dispose();
      node.labelTexture.dispose();
    }
    for (const edge of engine.edges) {
      edge.geometry.dispose();
      edge.material.dispose();
    }
    if (engine.arrows) {
      engine.edgeGroup.remove(engine.arrows);
      (engine.arrows as unknown as { dispose?: () => void }).dispose?.();
      engine.arrows = null;
    }
    engine.resources?.dispose();
    engine.nodeGroup.clear();
    engine.edgeGroup.clear();
    engine.labelGroup.clear();
    engine.nodes.clear();
    engine.edges.length = 0;
    engine.pickMeshes = [];
    engine.arrowEntries = [];
    engine.resources = resources;

    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const nodeIds = new Set(nodeById.keys());
    const depthById = computeDepths(focalId, edges, nodeIds);
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.sourcePaperId, (degree.get(edge.sourcePaperId) ?? 0) + 1);
      degree.set(edge.targetPaperId, (degree.get(edge.targetPaperId) ?? 0) + 1);
    }

    const colorByNode = new Map<string, string>();
    for (const node of nodeById.values()) colorByNode.set(node.id, palette.relationshipColors.CITES);
    for (const edge of edges) {
      const color = palette.relationshipColors[edge.type];
      if (edge.sourcePaperId === focalId) colorByNode.set(edge.targetPaperId, color);
      if (edge.targetPaperId === focalId) colorByNode.set(edge.sourcePaperId, color);
    }

    const {
      width: docWidth,
      height: docHeight,
      pageThickness,
      boardThickness,
      spineWidth,
      leafInset
    } = DOCUMENT_GEOMETRY;

    for (const node of nodes) {
      const position = positions.get(node.id) ?? { x: 0, y: 0, z: 0 };
      const isFocal = node.id === focalId;
      const baseScale = documentScale(node, isFocal, degree.get(node.id) ?? 0);
      const orientation = documentOrientationSeed(node.id);
      const group = new THREE.Group();
      group.position.set(position.x, position.y, position.z);
      group.userData.paperId = node.id;

      const addPart = (
        geometry: ThreeNS.BufferGeometry,
        material: ThreeNS.Material,
        x: number,
        y: number,
        z: number
      ): ThreeNS.Mesh => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.userData.paperId = node.id;
        group.add(mesh);
        engine.pickMeshes.push(mesh);
        return mesh;
      };

      // Bound folio: one vertex-colored body (boards/spine/gilt/ribbon),
      // a layered page block, and a hinged parchment title leaf.
      addPart(resources.geometries.body, resources.materials.body, 0, 0, 0);
      addPart(
        resources.geometries.pageBlock,
        resources.materials.pageBlock,
        spineWidth / 2,
        0,
        0
      );

      const hinge = new THREE.Group();
      hinge.position.set(
        -docWidth / 2 + spineWidth + leafInset,
        0,
        pageThickness / 2 + boardThickness / 2 + 0.012
      );
      hinge.rotation.y = DOCUMENT_GEOMETRY.hingeClosedAngle;
      group.add(hinge);

      const titleTexture = makeTitleLeafTexture(THREE, node);
      const leafMaterial = new THREE.MeshStandardMaterial({
        map: titleTexture,
        color: 0xffffff,
        roughness: 0.8,
        metalness: 0.02,
        emissive: new THREE.Color(palette.leafEmissive),
        emissiveIntensity: palette.leafEmissiveIntensity,
        side: THREE.DoubleSide
      });
      const leaf = new THREE.Mesh(resources.geometries.leaf, leafMaterial);
      leaf.userData.paperId = node.id;
      hinge.add(leaf);
      engine.pickMeshes.push(leaf);

      const frame = new THREE.LineSegments(
        resources.geometries.frame,
        resources.materials.focusFrame
      );
      frame.position.z = 0.03;
      frame.renderOrder = 8;
      frame.visible = false;
      frame.raycast = () => undefined;
      group.add(frame);

      const accent = isFocal
        ? resolvedTheme === "light"
          ? palette.relationshipColors.CITES
          : DOCUMENT_PALETTE.ivory
        : colorByNode.get(node.id) ?? palette.relationshipColors.CITES;
      const labelLayout = labelLayoutForTitle(node.title);
      const labelTexture = makeLabelTexture(THREE, node.title, accent, palette.labelPlate);
      const labelMaterial = new THREE.SpriteMaterial({
        map: labelTexture,
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      });
      const label = new THREE.Sprite(labelMaterial);
      label.visible = false;
      label.renderOrder = 20;
      label.raycast = () => undefined;
      engine.labelGroup.add(label);

      const depth = depthById.get(node.id) ?? 2;
      engine.nodeGroup.add(group);
      engine.nodes.set(node.id, {
        id: node.id,
        group,
        hinge,
        frame,
        label,
        labelMaterial,
        labelTexture,
        labelTitle: node.title,
        labelAccent: accent,
        labelAspect: labelLayout.aspect,
        labelBaseWidthPx: isFocal ? 300 : depth === 1 ? 215 : 180,
        baseScale,
        openAmount: 0,
        emphasis: baseScale,
        lift: 0,
        yawOffset: orientation.yawOffset,
        pitch: orientation.pitch,
        roll: orientation.roll,
        position: new THREE.Vector3(position.x, position.y, position.z)
      });
    }

    // Scholarly relationship filaments, attached to folio edges rather than centres.
    const arrowEntries: ArrowEntry[] = [];
    const tempStart = new THREE.Vector3();
    const tempEnd = new THREE.Vector3();
    const tempControl = new THREE.Vector3();
    const tempPoint = new THREE.Vector3();
    const tempPrev = new THREE.Vector3();
    const tempMid = new THREE.Vector3();
    const tempDirection = new THREE.Vector3();
    const tempPerp = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (const edge of edges) {
      const sourceNode = engine.nodes.get(edge.sourcePaperId);
      const targetNode = engine.nodes.get(edge.targetPaperId);
      if (!sourceNode || !targetNode) continue;
      const sourcePos = sourceNode.position;
      const targetPos = targetNode.position;
      tempDirection.copy(targetPos).sub(sourcePos);
      const distance = tempDirection.length();
      if (distance < 0.001) continue;
      tempDirection.multiplyScalar(1 / distance);
      const start = tempStart
        .copy(sourcePos)
        .addScaledVector(tempDirection, edgeAttachmentOffset(sourceNode.emphasis));
      const end = tempEnd
        .copy(targetPos)
        .addScaledVector(tempDirection, -edgeAttachmentOffset(targetNode.emphasis));
      const bendSeed = hashStringToUnit(`${edge.id}:bend`);
      const bend =
        (0.35 + bendSeed * 0.55) *
        (edge.type === "CITES" ? 0.75 : 1) *
        (edge.sourcePaperId < edge.targetPaperId ? 1 : -1);
      tempMid.copy(start).add(end).multiplyScalar(0.5);
      tempDirection.copy(end).sub(start);
      tempPerp
        .set(-tempDirection.z, 0.25 + Math.abs(tempDirection.y) * 0.1, tempDirection.x)
        .normalize();
      const control = tempControl.copy(tempMid).addScaledVector(tempPerp, bend);

      const steps = engine.quality === "low" ? 14 : 22;
      const positionsArray: number[] = [];
      for (let step = 0; step <= steps; step += 1) {
        curvePoint(start, control, end, step / steps, tempPoint);
        positionsArray.push(tempPoint.x, tempPoint.y, tempPoint.z);
      }
      const geometry = new engine.line.LineGeometry();
      geometry.setPositions(positionsArray);
      const style = RELATIONSHIP_STYLE[edge.type];
      const dash = relationshipDash(style.dash);
      const material = new engine.line.LineMaterial({
        color: new THREE.Color(palette.relationshipColors[edge.type]),
        linewidth: engine.quality === "low" ? 1.1 : 1.55,
        transparent: true,
        opacity: 0.55,
        dashed: dash.dashed,
        dashSize: dash.dashSize,
        gapSize: dash.gapSize,
        dashScale: 1,
        resolution: new THREE.Vector2(engine.viewWidth, engine.viewHeight),
        depthWrite: false,
        toneMapped: false
      });
      const line = new engine.line.Line2(geometry, material);
      (line as unknown as { computeLineDistances?: () => void }).computeLineDistances?.();
      line.renderOrder = 2;
      line.frustumCulled = false;
      engine.edgeGroup.add(line);

      const glyphMaterial = engine.glyphMaterials.get(edge.type);
      let glyph: ThreeNS.Sprite;
      if (glyphMaterial) {
        glyph = new THREE.Sprite(glyphMaterial);
      } else {
        glyph = new THREE.Sprite();
      }
      curvePoint(start, control, end, 0.5, tempPoint);
      glyph.position.set(tempPoint.x, tempPoint.y + 0.16, tempPoint.z);
      glyph.scale.set(0.42, 0.42, 1);
      glyph.visible = false;
      glyph.renderOrder = 12;
      glyph.raycast = () => undefined;
      engine.edgeGroup.add(glyph);

      const edgeObject: EdgeObject = {
        edge,
        line,
        geometry,
        material,
        glyph,
        arrowIndex: null
      };
      engine.edges.push(edgeObject);

      if (edge.type === "CITES") {
        curvePoint(start, control, end, 0.86, tempPoint);
        curvePoint(start, control, end, 0.78, tempPrev);
        const direction = tempDirection.copy(tempPoint).sub(tempPrev).normalize();
        const quaternion = new THREE.Quaternion().setFromUnitVectors(upAxis, direction);
        const entry: ArrowEntry = {
          edge: edgeObject,
          position: tempPoint.clone(),
          quaternion,
          baseScale: engine.quality === "low" ? 0.86 : 1.02
        };
        arrowEntries.push(entry);
        (edgeObject as { arrowIndex: number | null }).arrowIndex = arrowEntries.length - 1;
      }
    }

    if (arrowEntries.length > 0) {
      const arrows = new THREE.InstancedMesh(
        resources.geometries.arrow,
        resources.materials.arrow,
        arrowEntries.length
      );
      arrows.frustumCulled = false;
      arrows.renderOrder = 4;
      arrows.raycast = () => undefined;
      const matrix = new THREE.Matrix4();
      const scale = new THREE.Vector3();
      arrowEntries.forEach((entry, index) => {
        scale.setScalar(entry.baseScale);
        matrix.compose(entry.position, entry.quaternion, scale);
        arrows.setMatrixAt(index, matrix);
      });
      arrows.instanceMatrix.needsUpdate = true;
      engine.edgeGroup.add(arrows);
      engine.arrows = arrows;
      engine.arrowEntries = arrowEntries;
    }

    engine.nodeList = nodes;
    engine.edgeList = edges;
    engine.positionMap = positions;
  }, [nodes, edges, positions, focalId, resolvedTheme, engineTick]);

  // Highlight state updates without rebuilding geometry.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const THREE = engine.three;
    const activeId = hoveredId ?? selectedId ?? focalId;
    const widthActive = engine.quality === "low" ? 1.9 : 2.5;
    const widthIdle = engine.quality === "low" ? 0.9 : 1.15;
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    for (const edge of engine.edges) {
      const incident =
        edge.edge.sourcePaperId === activeId || edge.edge.targetPaperId === activeId;
      edge.material.opacity = incident ? 0.94 : 0.2;
      edge.material.linewidth = incident ? widthActive : widthIdle;
      edge.glyph.visible = incident;
      if (edge.arrowIndex !== null && engine.arrows) {
        const entry = engine.arrowEntries[edge.arrowIndex];
        if (entry) {
          scale.setScalar(incident ? entry.baseScale : 0.0001);
          matrix.compose(entry.position, entry.quaternion, scale);
          engine.arrows.setMatrixAt(edge.arrowIndex, matrix);
        }
      }
    }
    if (engine.arrows) engine.arrows.instanceMatrix.needsUpdate = true;
  }, [selectedId, hoveredId, focalId, nodes, edges, engineTick]);

  // Camera commands with interruption handling (latest command wins).
  useEffect(() => {
    if (!cameraCommand) return;
    const engine = engineRef.current;
    if (!engine) return;
    const THREE = engine.three;
    const { camera, controls } = engine;
    const currentPosition: [number, number, number] = [
      camera.position.x,
      camera.position.y,
      camera.position.z
    ];
    const currentTarget: [number, number, number] = [
      controls.target.x,
      controls.target.y,
      controls.target.z
    ];
    let nextPosition = new THREE.Vector3(...currentPosition);
    let nextTarget = new THREE.Vector3(...currentTarget);
    let duration: number = GALAXY_CAMERA.transitionMs;

    if (cameraCommand.kind === "focus" && cameraCommand.paperId) {
      const targetPos = positions.get(cameraCommand.paperId);
      if (!targetPos) return;
      const node = engine.nodes.get(cameraCommand.paperId);
      const framing = computeFocusCamera({
        target: [targetPos.x, targetPos.y, targetPos.z],
        currentPosition,
        currentTarget,
        fitFactor: engine.fitFactor,
        selectedScale: node
          ? documentEmphasisScale({
              baseScale: node.baseScale,
              isFocal: cameraCommand.paperId === focalId,
              isSelected: true,
              isHovered: false
            }) / node.baseScale
          : 1
      });
      nextPosition = new THREE.Vector3(...framing.position);
      nextTarget = new THREE.Vector3(...framing.target);
      duration = GALAXY_CAMERA.transitionMs;
    } else if (cameraCommand.kind === "restore" && cameraCommand.state) {
      const restored = computeRestoreCamera({
        position: cameraCommand.state.position,
        target: cameraCommand.state.target
      });
      nextPosition = new THREE.Vector3(...restored.position);
      nextTarget = new THREE.Vector3(...restored.target);
      duration = GALAXY_CAMERA.restoreTransitionMs;
    } else if (cameraCommand.kind === "zoom") {
      const zoomed = computeZoomCamera({
        currentPosition,
        currentTarget,
        factor: cameraCommand.factor ?? 1
      });
      nextPosition = new THREE.Vector3(...zoomed.position);
      nextTarget = new THREE.Vector3(...zoomed.target);
      duration = GALAXY_CAMERA.zoomTransitionMs;
    } else if (cameraCommand.kind === "reset") {
      const aspect =
        Math.max(engine.viewWidth, 1) / Math.max(engine.viewHeight, 1);
      const overview = computeOverviewCamera(aspect);
      nextPosition = new THREE.Vector3(...overview.position);
      nextTarget = new THREE.Vector3(...overview.target);
      duration = GALAXY_CAMERA.transitionMs;
    }

    if (reducedMotion) {
      engine.animation = null;
      camera.position.copy(nextPosition);
      controls.target.copy(nextTarget);
      controls.update();
      callbacksRef.current.onCameraState({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z]
      });
    } else {
      engine.animation = {
        startedAt: performance.now(),
        duration,
        fromPosition: camera.position.clone(),
        toPosition: nextPosition,
        fromTarget: controls.target.clone(),
        toTarget: nextTarget
      };
    }
  }, [cameraCommand, positions, reducedMotion, focalId, engineTick]);

  return (
    <div className="absolute inset-0" data-testid="galaxy-canvas" ref={containerRef}>
      <canvas
        aria-hidden="true"
        className="h-full w-full touch-none"
        data-testid="galaxy-webgl-canvas"
        ref={canvasRef}
      />
    </div>
  );
}
