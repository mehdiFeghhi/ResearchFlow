"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type * as ThreeNS from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import {
  PATH_THREAD_PATTERNS,
  pathThreadSwatchStyle,
  type AtlasEdge,
  type AtlasNode
} from "@/components/journey/journey-model";
import {
  JOURNEY_CAMERA,
  cameraElevationDegrees,
  computeEstablishingPose,
  computeFocusPose,
  computePathFocusPose,
  computePresetPose,
  interpolatePose,
  posesDiffer,
  type CameraPose
} from "@/components/journey/journey-camera";
import { JourneyFallback } from "@/components/journey/journey-fallback";
import type {
  JourneyEntityTypeValue,
  JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import {
  buildEnvironment,
  type ArtDirection,
  type EffectiveQuality,
  type UniverseEnvironment
} from "@/components/journey/journey-universe";
import {
  journeyNodeTheme,
  journeyPathColor,
  type JourneyNodeTheme
} from "@/components/journey/journey-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import type { ResolvedTheme } from "@/lib/theme";

type Quality = "auto" | "high" | "low";

type SelectionVisuals = {
  ring: ThreeNS.Mesh;
  outerRing: ThreeNS.Mesh;
  beam: ThreeNS.Mesh;
  glyph: ThreeNS.Mesh;
  halo: ThreeNS.Sprite;
  hover: ThreeNS.Mesh;
};

type CameraTransition = {
  from: CameraPose;
  to: CameraPose;
  startedAt: number;
  duration: number;
};

type Engine = {
  three: typeof ThreeNS;
  scene: ThreeNS.Scene;
  camera: ThreeNS.PerspectiveCamera;
  renderer: ThreeNS.WebGLRenderer;
  controls: OrbitControlsImpl;
  dataRoot: ThreeNS.Group;
  overlayRoot: ThreeNS.Group;
  environment: UniverseEnvironment;
  selection: SelectionVisuals;
  glowTexture: ThreeNS.Texture;
  transition: CameraTransition | null;
  lastInteraction: number;
  homePose: CameraPose;
  active: boolean;
  visible: boolean;
  software: boolean;
  effectiveQuality: EffectiveQuality;
  theme: ResolvedTheme;
  contextLost: boolean;
  startedAt: number;
  lastMetricsAt: number;
  setPoseImmediate: (pose: CameraPose) => void;
  startTransition: (pose: CameraPose, duration?: number) => void;
};

type EdgeUniforms = {
  uTime: { value: number };
  uMotion: { value: number };
  uHoverPath: { value: number };
  uHasHover: { value: number };
};

/**
 * Three.js Research Universe.
 *
 * A lightweight Three.js carpet carries three Persian art directions over one
 * canonical Journey model. Nodes and edges are drawn from the same snapshot in
 * every direction; only the woven composition changes. The renderer is mounted
 * only while the Atlas is visible and every GPU resource is disposed on unmount.
 */
export function JourneyAtlas({
  nodes,
  environmentNodes,
  edges,
  selectedKey,
  onSelect,
  resetSignal,
  quality,
  artDirection,
  reducedMotion,
  fallback,
  ariaLabel,
  regionLabels,
  focusedPathId = null,
  hoveredPathId = null,
  onHoverPath,
  onFocusPath,
  cameraCommand = null,
  layoutEditable = false,
  onNodeMove,
  onNodeMoveEnd,
  onNodeMoveCancel,
  onNodeNudge,
  dragHandleLabel = "Drag node to reposition",
  dragHandleShortLabel = "Drag",
  statusLabels,
  fallbackTitle,
  fallbackHint
}: {
  nodes: AtlasNode[];
  environmentNodes: AtlasNode[];
  edges: AtlasEdge[];
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  resetSignal: number;
  quality: Quality;
  artDirection: ArtDirection;
  reducedMotion: boolean;
  fallback: string;
  ariaLabel: string;
  regionLabels: Record<JourneyEntityTypeValue, string>;
  focusedPathId?: string | null;
  hoveredPathId?: string | null;
  onHoverPath?: (pathId: string | null) => void;
  onFocusPath?: (pathId: string | null) => void;
  cameraCommand?: { mode: "home" | "top" | "angled"; tick: number } | null;
  layoutEditable?: boolean;
  onNodeMove?: (key: string, x: number, z: number) => void;
  onNodeMoveEnd?: (key: string, x: number, z: number) => void;
  onNodeMoveCancel?: () => void;
  onNodeNudge?: (key: string, dx: number, dz: number) => void;
  dragHandleLabel?: string;
  dragHandleShortLabel?: string;
  statusLabels?: Partial<Record<JourneyNodeStatusValue, string>> | undefined;
  fallbackTitle?: string | undefined;
  fallbackHint?: string | undefined;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const nodeMeshRef = useRef<ThreeNS.InstancedMesh | null>(null);
  const nodeKeysRef = useRef<string[]>([]);
  const nodesByKeyRef = useRef(new Map<string, AtlasNode>());
  const selectedRef = useRef(selectedKey);
  const onSelectRef = useRef(onSelect);
  const ariaLabelRef = useRef(ariaLabel);
  const regionLabelsRef = useRef(regionLabels);
  const environmentNodesRef = useRef(environmentNodes);
  const reducedMotionRef = useRef(reducedMotion);
  const resolvedTheme = useResolvedTheme();
  const themeRef = useRef<ResolvedTheme>(resolvedTheme);
  themeRef.current = resolvedTheme;
  const edgeUniformsRef = useRef<EdgeUniforms | null>(null);
  const edgePickMeshRef = useRef<ThreeNS.Mesh | null>(null);
  const pathOrderRef = useRef<Map<string, number>>(new Map());
  const onHoverPathRef = useRef(onHoverPath);
  const onFocusPathRef = useRef(onFocusPath);
  const sceneHoverPathRef = useRef<string | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const selectedLabelRef = useRef<HTMLDivElement>(null);
  const hoveredLabelRef = useRef<HTMLDivElement>(null);
  const dragHandleRef = useRef<HTMLButtonElement>(null);
  const layoutEditableRef = useRef(layoutEditable);
  const onNodeMoveRef = useRef(onNodeMove);
  const onNodeMoveEndRef = useRef(onNodeMoveEnd);
  const onNodeMoveCancelRef = useRef(onNodeMoveCancel);
  const onNodeNudgeRef = useRef(onNodeNudge);
  const [ready, setReady] = useState(false);
  const [sceneVersion, setSceneVersion] = useState(0);
  const [failed, setFailed] = useState(false);
  const [renderEpoch, setRenderEpoch] = useState(0);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [sceneHoveredPathId, setSceneHoveredPathId] = useState<string | null>(null);

  const hoveredNode = useMemo(
    () => nodes.find((node) => node.key === hoveredKey) ?? null,
    [hoveredKey, nodes]
  );
  const selectedNode = useMemo(
    () => nodes.find((node) => node.key === selectedKey) ?? null,
    [nodes, selectedKey]
  );

  useEffect(() => {
    selectedRef.current = selectedKey;
  }, [selectedKey]);

  useEffect(() => {
    onSelectRef.current = onSelect;
    ariaLabelRef.current = ariaLabel;
    regionLabelsRef.current = regionLabels;
  }, [ariaLabel, onSelect, regionLabels]);

  useEffect(() => {
    hoveredRef.current = hoveredKey;
  }, [hoveredKey]);

  useEffect(() => {
    onHoverPathRef.current = onHoverPath;
    onFocusPathRef.current = onFocusPath;
  }, [onFocusPath, onHoverPath]);

  useEffect(() => {
    layoutEditableRef.current = layoutEditable;
    onNodeMoveRef.current = onNodeMove;
    onNodeMoveEndRef.current = onNodeMoveEnd;
    onNodeMoveCancelRef.current = onNodeMoveCancel;
    onNodeNudgeRef.current = onNodeNudge;
  }, [layoutEditable, onNodeMove, onNodeMoveCancel, onNodeMoveEnd, onNodeNudge]);

  const effectiveHoveredPathId = hoveredPathId || sceneHoveredPathId;
  useEffect(() => {
    sceneHoverPathRef.current = sceneHoveredPathId;
  }, [sceneHoveredPathId]);

  // Hover emphasis without rebuilding thread geometry.
  useEffect(() => {
    const uniforms = edgeUniformsRef.current;
    if (!uniforms) return;
    const index = effectiveHoveredPathId
      ? pathOrderRef.current.get(effectiveHoveredPathId)
      : undefined;
    uniforms.uHoverPath.value = index ?? -1;
    uniforms.uHasHover.value = index === undefined ? 0 : 1;
  }, [effectiveHoveredPathId, ready, edges, focusedPathId]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    nodesByKeyRef.current = new Map(nodes.map((node) => [node.key, node]));
  }, [nodes]);

  useEffect(() => {
    environmentNodesRef.current = environmentNodes;
  }, [environmentNodes]);

  // Renderer lifecycle: recreated only when the art direction or quality mode
  // changes, and disposed completely on unmount.
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    const startedAt = performance.now();
    void (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import(
          "three/examples/jsm/controls/OrbitControls.js"
        );
        const host = hostRef.current;
        if (!host || cancelled) return;

        const renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: quality === "high" || !probeSoftwareWebGL(),
          powerPreference: "high-performance"
        });
        const initialTheme = themeRef.current;
        const initialNodeTheme = journeyNodeTheme(initialTheme);
        renderer.setClearColor(initialTheme === "light" ? 0xe7dcc6 : 0x10294d, 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure =
          directionExposure(artDirection) * (initialTheme === "light" ? 1.0 : 1.08);
        renderer.domElement.className = "block h-full w-full touch-none";
        renderer.domElement.setAttribute("aria-label", ariaLabelRef.current);
        renderer.domElement.setAttribute("role", "img");
        host.appendChild(renderer.domElement);

        const software = detectSoftwareRenderer(renderer);
        const effective: EffectiveQuality =
          quality === "high" ? "high" : quality === "low" ? "low" : software ? "low" : "balanced";

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(
          48,
          1,
          0.1,
          2200
        );
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.rotateSpeed = 0.5;
        controls.zoomSpeed = 0.72;
        controls.panSpeed = 0.62;
        controls.minDistance = 12;
        controls.maxDistance = 360;
        controls.minPolarAngle = 0.05;
        controls.maxPolarAngle = Math.PI * 0.47;
        controls.screenSpacePanning = true;

        const glowTexture = makeGlowTexture(THREE);
        glowTexture.userData.shared = true;

        const environment = buildEnvironment(
          THREE,
          artDirection,
          effective,
          regionLabelsRef.current,
          glowTexture,
          environmentNodesRef.current,
          initialTheme
        );
        scene.add(environment.group);
        scene.fog = new THREE.FogExp2(environment.fogColor, environment.fogDensity);
        renderer.setClearColor(environment.skyColor, 1);

        const hostAspect = (host.clientWidth || 1) / (host.clientHeight || 1);
        const compact = isCompactStage(host);
        const homePose = computeEstablishingPose({
          base: environment.camera,
          nodes: environmentNodesRef.current,
          aspect: hostAspect,
          compact
        });
        camera.position.set(...homePose.position);
        controls.target.set(...homePose.target);
        controls.update();

        renderer.shadowMap.enabled = environment.shadows.enabled;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setPixelRatio(
          Math.min(
            window.devicePixelRatio || 1,
            effective === "high" ? 2 : effective === "balanced" ? 1.5 : software ? 0.82 : 1.15
          )
        );

        const dataRoot = new THREE.Group();
        scene.add(dataRoot);
        const overlayRoot = new THREE.Group();
        scene.add(overlayRoot);

        const initialBlending =
          initialNodeTheme.selection.blending === "additive"
            ? THREE.AdditiveBlending
            : THREE.NormalBlending;
        const selectionRingMaterial = new THREE.MeshBasicMaterial({
          color: initialNodeTheme.selection.ring,
          transparent: true,
          opacity: 0.9,
          blending: initialBlending,
          depthWrite: false,
          toneMapped: false
        });
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.52, 0.04, 8, 88),
          selectionRingMaterial
        );
        ring.rotation.x = Math.PI / 2;
        ring.visible = false;
        scene.add(ring);

        const outerRing = new THREE.Mesh(
          new THREE.TorusGeometry(3.38, 0.016, 6, 100),
          new THREE.MeshBasicMaterial({
            color: initialNodeTheme.selection.outer,
            transparent: true,
            opacity: 0.55,
            blending: initialBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        outerRing.rotation.x = Math.PI / 2;
        outerRing.visible = false;
        scene.add(outerRing);

        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 1, 8, 1, true),
          new THREE.MeshBasicMaterial({
            color: initialNodeTheme.selection.beam,
            transparent: true,
            opacity: 0.42,
            blending: initialBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false
          })
        );
        beam.visible = false;
        scene.add(beam);

        const glyph = new THREE.Mesh(
          new THREE.PlaneGeometry(10.2, 10.2),
          new THREE.MeshBasicMaterial({
            map: glowTexture,
            color: initialNodeTheme.selection.glyph,
            transparent: true,
            opacity: 0.35,
            blending: initialBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        glyph.rotation.x = -Math.PI / 2;
        glyph.visible = false;
        scene.add(glyph);

        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTexture,
            color: initialNodeTheme.selection.halo,
            transparent: true,
            opacity: 0.55,
            blending: initialBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        halo.scale.set(9.4, 9.4, 1);
        halo.visible = false;
        scene.add(halo);

        const hover = new THREE.Mesh(
          new THREE.TorusGeometry(2.68, 0.022, 6, 72),
          new THREE.MeshBasicMaterial({
            color: initialNodeTheme.selection.hover,
            transparent: true,
            opacity: 0.6,
            blending: initialBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        hover.rotation.x = Math.PI / 2;
        hover.visible = false;
        scene.add(hover);

        const engine: Engine = {
          three: THREE,
          scene,
          camera,
          renderer,
          controls,
          dataRoot,
          overlayRoot,
          environment,
          selection: { ring, outerRing, beam, glyph, halo, hover },
          glowTexture,
          transition: null,
          lastInteraction: performance.now(),
          homePose,
          active: true,
          visible: true,
          software,
          effectiveQuality: effective,
          theme: initialTheme,
          contextLost: false,
          startedAt,
          lastMetricsAt: 0,
          setPoseImmediate: () => undefined,
          startTransition: () => undefined
        };
        engine.setPoseImmediate = (pose: CameraPose) => {
          camera.position.set(...pose.position);
          controls.target.set(...pose.target);
          controls.update();
          engine.transition = null;
          host.dataset.journeyTransition = "idle";
        };
        engine.startTransition = (
          pose: CameraPose,
          duration: number = JOURNEY_CAMERA.transitionMs
        ) => {
          if (engine.contextLost) return;
          const current: CameraPose = {
            position: [camera.position.x, camera.position.y, camera.position.z],
            target: [controls.target.x, controls.target.y, controls.target.z]
          };
          if (reducedMotionRef.current || !posesDiffer(current, pose, 0.04)) {
            engine.setPoseImmediate(pose);
            return;
          }
          engine.transition = {
            from: current,
            to: pose,
            startedAt: performance.now(),
            duration: Math.min(
              JOURNEY_CAMERA.maxTransitionMs,
              Math.max(JOURNEY_CAMERA.minTransitionMs, duration)
            )
          };
          host.dataset.journeyTransition = "active";
        };
        engineRef.current = engine;
        host.dataset.journeyState = "ready";

        const resize = () => {
          const width = host.clientWidth || 1;
          const height = host.clientHeight || 1;
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height, false);
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(host);

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let downX = 0;
        let downY = 0;
        let lastHoverCheck = 0;
        const pointerToNdc = (event: PointerEvent) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        };
        type PickTarget = { nodeKey: string | null; pathId: string | null };
        const pickTarget = (event: PointerEvent): PickTarget => {
          pointerToNdc(event);
          raycaster.setFromCamera(pointer, camera);
          const mesh = nodeMeshRef.current;
          if (mesh) {
            const hits = raycaster.intersectObject(mesh, false);
            const hit = hits.find((item) => typeof item.instanceId === "number");
            if (hit && hit.instanceId !== undefined) {
              const key = nodeKeysRef.current[hit.instanceId];
              if (key) return { nodeKey: key, pathId: null };
            }
          }
          const edgeMesh = edgePickMeshRef.current;
          if (edgeMesh) {
            const hits = raycaster.intersectObject(edgeMesh, false);
            const mapping = edgeMesh.userData.facePathIds as string[] | undefined;
            for (const hit of hits) {
              if (typeof hit.faceIndex !== "number") continue;
              const pathId = mapping?.[hit.faceIndex] ?? null;
              if (pathId) return { nodeKey: null, pathId };
            }
          }
          return { nodeKey: null, pathId: null };
        };
        const applySceneHoverPath = (pathId: string | null) => {
          if (sceneHoverPathRef.current === pathId) return;
          sceneHoverPathRef.current = pathId;
          setSceneHoveredPathId(pathId);
          onHoverPathRef.current?.(pathId);
        };
        type NodeDrag = {
          key: string;
          planeY: number;
          offsetX: number;
          offsetZ: number;
          startX: number;
          startY: number;
          active: boolean;
          pointerId: number;
          lastX: number;
          lastZ: number;
        };
        let nodeDrag: NodeDrag | null = null;
        let handleDrag: NodeDrag | null = null;
        const clampLayout = (value: number) => Math.max(-120, Math.min(120, value));
        const groundPointAt = (clientX: number, clientY: number, planeY: number) => {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
          const hit = new THREE.Vector3();
          return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
        };
        const updateDragFromPointer = (drag: NodeDrag, event: PointerEvent) => {
          if (!drag.active) {
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 4) {
              return;
            }
            drag.active = true;
            controls.enabled = false;
            renderer.domElement.style.cursor = "grabbing";
            setHoveredKey(null);
            applySceneHoverPath(null);
          }
          const hit = groundPointAt(event.clientX, event.clientY, drag.planeY);
          if (!hit) return;
          drag.lastX = clampLayout(hit.x + drag.offsetX);
          drag.lastZ = clampLayout(hit.z + drag.offsetZ);
          const current = nodesByKeyRef.current.get(drag.key);
          if (current) {
            current.position = { ...current.position, x: drag.lastX, z: drag.lastZ };
          }
          onNodeMoveRef.current?.(drag.key, drag.lastX, drag.lastZ);
        };
        const finishDrag = (drag: NodeDrag | null, cancelled: boolean) => {
          if (!drag) return;
          controls.enabled = true;
          renderer.domElement.style.cursor = "grab";
          if (!drag.active && !cancelled && drag === nodeDrag) {
            onSelectRef.current(drag.key);
          } else if (drag.active && drag !== handleDrag) {
            if (cancelled) onNodeMoveCancelRef.current?.();
            else onNodeMoveEndRef.current?.(drag.key, drag.lastX, drag.lastZ);
          }
        };
        const onWindowPointerMove = (event: PointerEvent) => {
          if (nodeDrag && event.pointerId === nodeDrag.pointerId) {
            updateDragFromPointer(nodeDrag, event);
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          if (handleDrag) {
            updateDragFromPointer(handleDrag, event);
            event.preventDefault();
            event.stopPropagation();
          }
        };
        const onWindowPointerUp = (event: PointerEvent) => {
          if (nodeDrag && event.pointerId === nodeDrag.pointerId) {
            const drag = nodeDrag;
            nodeDrag = null;
            if (drag.active && drag.pointerId !== undefined) {
              try {
                renderer.domElement.releasePointerCapture(drag.pointerId);
              } catch {
                // pointer capture may already be released
              }
            }
            finishDrag(drag, false);
            event.stopPropagation();
            return;
          }
          if (handleDrag) {
            const drag = handleDrag;
            handleDrag = null;
            controls.enabled = true;
            renderer.domElement.style.cursor = "grab";
            if (drag.active) {
              onNodeMoveEndRef.current?.(drag.key, drag.lastX, drag.lastZ);
            } else {
              onSelectRef.current(drag.key);
            }
            event.stopPropagation();
          }
        };
        const onWindowPointerCancel = (event: PointerEvent) => {
          if (nodeDrag && event.pointerId === nodeDrag.pointerId) {
            const drag = nodeDrag;
            nodeDrag = null;
            finishDrag(drag, true);
          }
          if (handleDrag) {
            handleDrag = null;
            controls.enabled = true;
            onNodeMoveCancelRef.current?.();
          }
        };
        const onPointerDown = (event: PointerEvent) => {
          downX = event.clientX;
          downY = event.clientY;
          engine.lastInteraction = performance.now();
          if (!layoutEditableRef.current) return;
          const target = pickTarget(event);
          if (!target.nodeKey) return;
          const node = nodesByKeyRef.current.get(target.nodeKey);
          if (!node) return;
          const hit = groundPointAt(event.clientX, event.clientY, node.position.y);
          if (!hit) return;
          nodeDrag = {
            key: node.key,
            planeY: node.position.y,
            offsetX: node.position.x - hit.x,
            offsetZ: node.position.z - hit.z,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
            pointerId: event.pointerId,
            lastX: node.position.x,
            lastZ: node.position.z
          };
          engine.transition = null;
          event.stopPropagation();
          event.preventDefault();
          try {
            renderer.domElement.setPointerCapture(event.pointerId);
          } catch {
            // capture is best-effort
          }
        };
        const onPointerUp = (event: PointerEvent) => {
          if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;
          const target = pickTarget(event);
          if (target.nodeKey) onSelectRef.current(target.nodeKey);
          else if (target.pathId) onFocusPathRef.current?.(target.pathId);
          else onSelectRef.current(null);
        };
        const onPointerMove = (event: PointerEvent) => {
          const now = performance.now();
          if (now - lastHoverCheck < 45) return;
          lastHoverCheck = now;
          const target = pickTarget(event);
          renderer.domElement.style.cursor = target.nodeKey
            ? layoutEditableRef.current
              ? "grab"
              : "pointer"
            : target.pathId
              ? "pointer"
              : "grab";
          setHoveredKey((current) => (current === target.nodeKey ? current : target.nodeKey));
          applySceneHoverPath(target.nodeKey ? null : target.pathId);
        };
        const onPointerLeave = () => {
          setHoveredKey(null);
          applySceneHoverPath(null);
          renderer.domElement.style.cursor = "grab";
        };
        const onHostHandlePointerDown = (event: PointerEvent) => {
          const target = event.target as HTMLElement | null;
          if (!target?.closest("[data-journey-drag-handle]")) return;
          if (!layoutEditableRef.current) return;
          const key = selectedRef.current;
          if (!key) return;
          const node = nodesByKeyRef.current.get(key);
          if (!node) return;
          const hit = groundPointAt(event.clientX, event.clientY, node.position.y);
          if (!hit) return;
          handleDrag = {
            key,
            planeY: node.position.y,
            offsetX: node.position.x - hit.x,
            offsetZ: node.position.z - hit.z,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
            pointerId: event.pointerId,
            lastX: node.position.x,
            lastZ: node.position.z
          };
          controls.enabled = false;
          engine.transition = null;
          event.preventDefault();
          event.stopPropagation();
        };
        const onHostHandleKeyDown = (event: KeyboardEvent) => {
          const target = event.target as HTMLElement | null;
          if (!target?.closest("[data-journey-drag-handle]")) return;
          const key = selectedRef.current;
          if (!key || !layoutEditableRef.current) return;
          const step = event.shiftKey ? 4.8 : 2.4;
          let dx = 0;
          let dz = 0;
          if (event.key === "ArrowLeft") dx = -step;
          else if (event.key === "ArrowRight") dx = step;
          else if (event.key === "ArrowUp") dz = -step;
          else if (event.key === "ArrowDown") dz = step;
          else return;
          event.preventDefault();
          event.stopPropagation();
          onNodeNudgeRef.current?.(key, dx, dz);
        };
        renderer.domElement.addEventListener("pointerdown", onPointerDown, true);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.addEventListener("pointermove", onPointerMove);
        renderer.domElement.addEventListener("pointerleave", onPointerLeave);
        window.addEventListener("pointermove", onWindowPointerMove, true);
        window.addEventListener("pointerup", onWindowPointerUp, true);
        window.addEventListener("pointercancel", onWindowPointerCancel, true);
        host.addEventListener("pointerdown", onHostHandlePointerDown, true);
        host.addEventListener("keydown", onHostHandleKeyDown);

        const onVisibility = () => {
          engine.active = !document.hidden;
        };
        document.addEventListener("visibilitychange", onVisibility);
        const intersectionObserver = new IntersectionObserver(
          (entries) => {
            engine.visible = entries.some((entry) => entry.isIntersecting);
          },
          { threshold: 0.02 }
        );
        intersectionObserver.observe(host);

        controls.addEventListener("start", () => {
          engine.transition = null;
          engine.lastInteraction = performance.now();
        });

        const onContextLost = (event: Event) => {
          event.preventDefault();
          engine.contextLost = true;
          engine.transition = null;
          host.dataset.journeyContext = "lost";
          setFailed(true);
        };
        const onContextRestored = () => {
          engine.contextLost = false;
          host.dataset.journeyContext = "ok";
          setRenderEpoch((value) => value + 1);
        };
        renderer.domElement.addEventListener("webglcontextlost", onContextLost);
        renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

        let raf = 0;
        const clock = new THREE.Clock();
        const projected = new THREE.Vector3();
        const tmpColor = new THREE.Color();

        const positionLabel = (element: HTMLDivElement | null, key: string | null) => {
          if (!element) return;
          const node = key ? nodesByKeyRef.current.get(key) : null;
          if (!node) {
            element.style.opacity = "0";
            return;
          }
          projected.set(node.position.x, node.position.y + 5.0, node.position.z);
          projected.project(camera);
          if (projected.z > 1) {
            element.style.opacity = "0";
            return;
          }
          const width = host.clientWidth;
          const height = host.clientHeight;
          const x = (projected.x * 0.5 + 0.5) * width;
          const y = (-projected.y * 0.5 + 0.5) * height;
          element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
          element.style.opacity = "1";
        };

        let lastEnvMicroBlend = -1;
        let lastNodeMicroBlend = -1;
        let lastIlluminationBlend = -1;
        const frame = () => {
          raf = requestAnimationFrame(frame);
          if (!engine.active || !engine.visible || engine.contextLost) return;
          const delta = clock.getDelta();
          const time = clock.elapsedTime;
          const motion = !reducedMotionRef.current;
          const now = performance.now();

          if (engine.transition) {
            if (!motion) {
              engine.setPoseImmediate(engine.transition.to);
            } else {
              const progress = (now - engine.transition.startedAt) / engine.transition.duration;
              const pose = interpolatePose(engine.transition.from, engine.transition.to, progress);
              camera.position.set(...pose.position);
              controls.target.set(...pose.target);
              if (progress >= 1) {
                engine.transition = null;
                host.dataset.journeyTransition = "idle";
              }
            }
          }
          controls.update();

          if (motion) {
            for (const animate of environment.animations) animate(time, delta);
          }
          if (edgeUniformsRef.current) {
            edgeUniformsRef.current.uTime.value = time;
            edgeUniformsRef.current.uMotion.value = motion ? 1 : 0;
          }

          // Macro / meso / micro evolution: close examination reveals a finer
          // layer of woven ornament and engraved node rings. Fades are smooth
          // so zooming in or out never pops geometry in or out.
          const viewDistance = camera.position.distanceTo(controls.target);
          const envMicroBlend = 1 - smoothstepRange(84, 122, viewDistance);
          const nodeMicroBlend = 1 - smoothstepRange(90, 130, viewDistance);
          const illuminationBlend =
            quality === "low" ? 1 - smoothstepRange(150, 198, viewDistance) : 1;
          if (blendChanged(envMicroBlend, lastEnvMicroBlend)) {
            lastEnvMicroBlend = envMicroBlend;
            setGroupBlend(environment.micro, envMicroBlend);
          }
          const nodeMicro = dataRoot.getObjectByName("node-micro");
          if (nodeMicro && blendChanged(nodeMicroBlend, lastNodeMicroBlend)) {
            lastNodeMicroBlend = nodeMicroBlend;
            setGroupBlend(nodeMicro, nodeMicroBlend);
          }
          if (blendChanged(illuminationBlend, lastIlluminationBlend)) {
            lastIlluminationBlend = illuminationBlend;
            setGroupBlend(environment.illumination, illuminationBlend);
          }

          const selected = selectedRef.current
            ? nodesByKeyRef.current.get(selectedRef.current)
            : null;
          if (selected) {
            const selectedFloor = environment.floorY(selected);
            const sharedScale = selected.shared ? 1.14 : 1;
            ring.visible = true;
            ring.position.set(selected.position.x, selectedFloor + 0.15, selected.position.z);
            const pulse = motion ? 1 + Math.sin(time * 1.6) * 0.032 : 1;
            ring.scale.setScalar(pulse * sharedScale);
            (ring.material as ThreeNS.MeshBasicMaterial).opacity =
              motion ? 0.66 + Math.sin(time * 1.6) * 0.14 : 0.8;

            outerRing.visible = true;
            outerRing.position.set(
              selected.position.x,
              selectedFloor + 0.19,
              selected.position.z
            );
            outerRing.rotation.z = motion ? time * 0.14 : 0;
            outerRing.scale.setScalar(sharedScale);

            const beamHeight = Math.max(1.8, selected.position.y - selectedFloor + 2.4);
            beam.visible = true;
            beam.scale.set(1, beamHeight, 1);
            beam.position.set(
              selected.position.x,
              selectedFloor + beamHeight / 2,
              selected.position.z
            );

            glyph.visible = true;
            glyph.position.set(selected.position.x, selectedFloor + 0.045, selected.position.z);
            glyph.scale.setScalar(selected.shared ? 1.35 : 1);
            (glyph.material as ThreeNS.MeshBasicMaterial).opacity = motion
              ? 0.24 + Math.sin(time * 1.3) * 0.06
              : 0.3;

            halo.visible = true;
            halo.position.set(
              selected.position.x,
              selected.position.y + 0.7,
              selected.position.z
            );
          } else {
            ring.visible = false;
            outerRing.visible = false;
            beam.visible = false;
            glyph.visible = false;
            halo.visible = false;
          }

          const hovered = hoveredRef.current
            ? nodesByKeyRef.current.get(hoveredRef.current)
            : null;
          if (hovered) {
            hover.visible = true;
            hover.position.set(
              hovered.position.x,
              environment.floorY(hovered) + 0.2,
              hovered.position.z
            );
          } else {
            hover.visible = false;
          }

          positionLabel(selectedLabelRef.current, selectedRef.current);
          positionLabel(hoveredLabelRef.current, hoveredRef.current);
          const handleElement = dragHandleRef.current;
          if (handleElement) {
            const selectedForHandle = selectedRef.current
              ? nodesByKeyRef.current.get(selectedRef.current)
              : null;
            if (!selectedForHandle || !layoutEditableRef.current) {
              handleElement.style.opacity = "0";
              handleElement.style.pointerEvents = "none";
            } else {
              projected.set(
                selectedForHandle.position.x,
                selectedForHandle.position.y,
                selectedForHandle.position.z
              );
              projected.project(camera);
              if (projected.z > 1) {
                handleElement.style.opacity = "0";
                handleElement.style.pointerEvents = "none";
              } else {
                const width = host.clientWidth;
                const height = host.clientHeight;
                const x = (projected.x * 0.5 + 0.5) * width;
                const y = (-projected.y * 0.5 + 0.5) * height;
                handleElement.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -165%)`;
                handleElement.style.opacity = "1";
                handleElement.style.pointerEvents = "auto";
              }
            }
          }

          renderer.render(scene, camera);

          if (now - engine.lastMetricsAt > 250) {
            engine.lastMetricsAt = now;
            const visibleNodes = countVisibleNodes(
              THREE,
              camera,
              host.clientWidth || 1,
              host.clientHeight || 1,
              nodesByKeyRef.current.values()
            );
            const currentPose: CameraPose = {
              position: [camera.position.x, camera.position.y, camera.position.z],
              target: [controls.target.x, controls.target.y, controls.target.z]
            };
            const info = renderer.info;
            host.dataset.journeyQuality = engine.effectiveQuality;
            host.dataset.journeyRenderer = engine.software ? "software" : "hardware";
            host.dataset.journeyDrawCalls = String(info.render.calls);
            host.dataset.journeyTriangles = String(info.render.triangles);
            host.dataset.journeyGeometries = String(info.memory.geometries);
            host.dataset.journeyTextures = String(info.memory.textures);
            host.dataset.journeyCameraElevation = cameraElevationDegrees(currentPose).toFixed(1);
            host.dataset.journeyCameraDistance = camera.position.distanceTo(controls.target).toFixed(1);
            host.dataset.journeyNodeCount = String(nodesByKeyRef.current.size);
            host.dataset.journeyVisibleNodes = String(visibleNodes);
            host.dataset.journeyVisibleRatio =
              nodesByKeyRef.current.size > 0
                ? (visibleNodes / nodesByKeyRef.current.size).toFixed(3)
                : "1.000";
            host.dataset.journeyTransition = engine.transition ? "active" : "idle";
            host.dataset.journeyContext = engine.contextLost ? "lost" : "ok";
          }
          void tmpColor;
        };
        frame();
        host.dataset.journeyInitMs = String(Math.round(performance.now() - startedAt));
        setFailed(false);
        setReady(true);
        setSceneVersion((value) => value + 1);

        cleanup = () => {
          cancelAnimationFrame(raf);
          observer.disconnect();
          intersectionObserver.disconnect();
          document.removeEventListener("visibilitychange", onVisibility);
          renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
          renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
          renderer.domElement.removeEventListener("pointerdown", onPointerDown, true);
          renderer.domElement.removeEventListener("pointerup", onPointerUp);
          renderer.domElement.removeEventListener("pointermove", onPointerMove);
          renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
          window.removeEventListener("pointermove", onWindowPointerMove, true);
          window.removeEventListener("pointerup", onWindowPointerUp, true);
          window.removeEventListener("pointercancel", onWindowPointerCancel, true);
          host.removeEventListener("pointerdown", onHostHandlePointerDown, true);
          host.removeEventListener("keydown", onHostHandleKeyDown);
          controls.dispose();
          disposeGroup(THREE, environment.group);
          disposeGroup(THREE, dataRoot);
          disposeGroup(THREE, overlayRoot);
          disposeObject(THREE, ring);
          disposeObject(THREE, outerRing);
          disposeObject(THREE, beam);
          disposeObject(THREE, glyph);
          disposeObject(THREE, hover);
          disposeObject(THREE, halo);
          glowTexture.dispose();
          renderer.shadowMap.enabled = false;
          renderer.dispose();
          renderer.forceContextLoss();
          renderer.domElement.remove();
          engineRef.current = null;
          edgeUniformsRef.current = null;
          edgePickMeshRef.current = null;
          pathOrderRef.current = new Map();
          nodeMeshRef.current = null;
          host.dataset.journeyState = "loading";
          setReady(false);
        };
      } catch {
        if (hostRef.current) hostRef.current.dataset.journeyState = "fallback";
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
    // The camera/scene is intentionally rebuilt when the art direction,
    // quality or restored WebGL context epoch changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artDirection, quality, renderEpoch]);

  // Appearance change: rebuild only the carpet environment in place and
  // restyle selection visuals. Renderer, controls, camera pose, selected
  // resource, focused path and layout state are preserved; the data layer
  // effect below rebuilds node/thread materials with the new palette.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    if (engine.theme === resolvedTheme) return;
    const THREE = engine.three;
    const nodeTheme = journeyNodeTheme(resolvedTheme);
    engine.theme = resolvedTheme;
    disposeGroup(THREE, engine.environment.group);
    engine.scene.remove(engine.environment.group);
    const environment = buildEnvironment(
      THREE,
      artDirection,
      engine.effectiveQuality,
      regionLabelsRef.current,
      engine.glowTexture,
      environmentNodesRef.current,
      resolvedTheme
    );
    engine.scene.add(environment.group);
    engine.environment = environment;
    engine.scene.fog = new THREE.FogExp2(environment.fogColor, environment.fogDensity);
    engine.renderer.setClearColor(environment.skyColor, 1);
    engine.renderer.toneMappingExposure =
      directionExposure(artDirection) * (resolvedTheme === "light" ? 1.0 : 1.08);
    const blending =
      nodeTheme.selection.blending === "additive"
        ? THREE.AdditiveBlending
        : THREE.NormalBlending;
    const restyle = (object: ThreeNS.Mesh | ThreeNS.Sprite, color: string) => {
      const material = object.material as ThreeNS.Material & { color?: ThreeNS.Color };
      if (material.color) material.color.set(color);
      material.blending = blending;
      material.needsUpdate = true;
    };
    restyle(engine.selection.ring, nodeTheme.selection.ring);
    restyle(engine.selection.outerRing, nodeTheme.selection.outer);
    restyle(engine.selection.beam, nodeTheme.selection.beam);
    restyle(engine.selection.glyph, nodeTheme.selection.glyph);
    restyle(engine.selection.halo, nodeTheme.selection.halo);
    restyle(engine.selection.hover, nodeTheme.selection.hover);
  }, [resolvedTheme, ready, artDirection]);

  // Data lifecycle: canonical resources and researcher threads are rebuilt when
  // the filtered dataset, focus path, or camera-ready state changes. Every node
  // family is an instanced ornamental object; no resource is duplicated.
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    const { three: THREE, dataRoot, environment } = engine;
    const nodeTheme = journeyNodeTheme(resolvedTheme);
    disposeGroup(THREE, dataRoot);
    dataRoot.clear();
    edgeUniformsRef.current = null;
    edgePickMeshRef.current = null;
    const pathOrder = new Map<string, number>();
    for (const edge of edges) {
      if (!pathOrder.has(edge.pathId)) pathOrder.set(edge.pathId, pathOrder.size);
    }
    pathOrderRef.current = pathOrder;

    const nodeMap = new Map(nodes.map((node) => [node.key, node]));
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const ivory = new THREE.Color(nodeTheme.ivory);
    const gold = new THREE.Color(nodeTheme.gold);
    const floorPoint = nodes[0] ?? environmentNodes[0] ?? null;
    const baseFloor = floorPoint ? environment.floorY(floorPoint) : 0.32;

    const frameMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.52,
      emissive: new THREE.Color(nodeTheme.frameEmissive),
      emissiveIntensity: nodeTheme.frameEmissiveIntensity,
      side: THREE.DoubleSide
    });
    const gemMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.28,
      emissive: new THREE.Color(nodeTheme.gemEmissive),
      emissiveIntensity: nodeTheme.gemEmissiveIntensity,
      flatShading: true
    });
    const silkMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.32,
      metalness: 0.44,
      emissive: new THREE.Color(nodeTheme.silkEmissive),
      emissiveIntensity: nodeTheme.silkEmissiveIntensity,
      side: THREE.DoubleSide
    });

    const muted = new THREE.Color(nodeTheme.muted);
    const focusMatches = (node: AtlasNode) =>
      focusedPathId == null ||
      node.participants.some((participant) => participant.pathId === focusedPathId);
    const frameTint = (node: AtlasNode) => {
      if (node.targetArchived) return nodeTheme.frameTint.archived;
      if (node.status === "COMPLETED") return nodeTheme.frameTint.completed;
      if (node.status === "ACTIVE") return nodeTheme.frameTint.active;
      if (node.status === "BLOCKED") return nodeTheme.frameTint.blocked;
      if (node.status === "ABANDONED") return nodeTheme.frameTint.abandoned;
      return nodeTheme.frameTint.fallback;
    };
    const applyNodeTone = (node: AtlasNode, base: string) => {
      color.set(base);
      if (node.status === "ABANDONED") color.lerp(muted, 0.38);
      if (node.targetArchived) color.lerp(muted, 0.48);
      if (!focusMatches(node)) color.lerp(muted, 0.52);
      return color;
    };

    /* --------------------------- ornamental plinth -------------------------- */
    if (nodes.length > 0) {
      const baseStar = extrudeFlat(THREE, starShape2(THREE, 8, 1.58, 1.06, Math.PI / 8), 0.15);
      const bases = new THREE.InstancedMesh(baseStar, frameMaterial, nodes.length);
      const statusRing = new THREE.InstancedMesh(
        new THREE.TorusGeometry(1, 0.05, 6, 44),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.76,
          depthWrite: false,
          toneMapped: false
        }),
        nodes.length
      );
      const halos = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: engine.glowTexture,
          color: nodeTheme.plinthHaloColor,
          transparent: true,
          opacity: nodeTheme.plinthHaloOpacity,
          depthWrite: false
        }),
        nodes.length
      );
      halos.renderOrder = 2;
      nodes.forEach((node, index) => {
        const floor = environment.floorY(node);
        const scale = node.entityType === "TASK" ? 0.88 : node.entityType === "TOPIC" ? 1.1 : 1;
        const haloRadius =
          (node.entityType === "TOPIC"
            ? 3.35
            : node.entityType === "REPORT"
              ? 3.2
              : node.entityType === "PAPER"
                ? 2.85
                : node.entityType === "FINDING"
                  ? 2.95
                  : 2.35) *
          NODE_SCALE *
          (node.shared ? 1.14 : 1);
        dummy.position.set(node.position.x, floor + 0.06, node.position.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.setScalar(haloRadius * 2);
        dummy.updateMatrix();
        halos.setMatrixAt(index, dummy.matrix);

        dummy.position.set(node.position.x, floor + 0.03, node.position.z);
        dummy.rotation.set(0, (hashString(node.key) % 360) * (Math.PI / 180), 0);
        dummy.scale.setScalar(scale * NODE_SCALE * (node.shared ? 1.05 : 1));
        dummy.updateMatrix();
        bases.setMatrixAt(index, dummy.matrix);
        bases.setColorAt(index, applyNodeTone(node, frameTint(node)));

        dummy.position.set(node.position.x, floor + 0.2, node.position.z);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.scale.setScalar(
          (node.entityType === "TOPIC" ? 1.82 : node.entityType === "REPORT" ? 1.72 : 1.55) *
            NODE_SCALE *
            (node.shared ? 1.1 : 1)
        );
        dummy.updateMatrix();
        statusRing.setMatrixAt(index, dummy.matrix);
        statusRing.setColorAt(index, applyNodeTone(node, nodeTheme.statusAccent[node.status]));
      });
      bases.instanceMatrix.needsUpdate = true;
      if (bases.instanceColor) bases.instanceColor.needsUpdate = true;
      statusRing.instanceMatrix.needsUpdate = true;
      if (statusRing.instanceColor) statusRing.instanceColor.needsUpdate = true;
      halos.instanceMatrix.needsUpdate = true;
      dataRoot.add(halos, bases, statusRing);
    }

    /* ------------------------------ node families --------------------------- */
    const byType = (type: JourneyEntityTypeValue) => nodes.filter((node) => node.entityType === type);
    const topics = byType("TOPIC");
    const papers = byType("PAPER");
    const findings = byType("FINDING");
    const reports = byType("REPORT");
    const tasks = byType("TASK");
    const websites = byType("WEBSITE");
    const bodyY = (node: AtlasNode) => node.position.y - 0.13;

    const addFamily = (
      geometry: ThreeNS.BufferGeometry,
      material: ThreeNS.Material,
      list: AtlasNode[],
      tint: (node: AtlasNode) => string,
      opts: {
        y?: (node: AtlasNode) => number;
        scale?: number;
        flat?: boolean;
        rotationY?: number;
      } = {}
    ) => {
      if (list.length === 0) {
        geometry.dispose();
        return null;
      }
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((node, index) => {
        dummy.position.set(node.position.x, opts.y ? opts.y(node) : bodyY(node), node.position.z);
        dummy.rotation.set(0, opts.rotationY ?? Math.PI / 8, 0);
        dummy.scale.setScalar((opts.scale ?? 1) * NODE_SCALE * (node.shared ? 1.04 : 1));
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(index, applyNodeTone(node, tint(node)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      dataRoot.add(mesh);
      return mesh;
    };

    // Research questions / objectives — prominent twelve-fold medallions.
    addFamily(
      extrudeFlat(THREE, starShape2(THREE, 12, 2.36, 1.63, Math.PI / 12), 0.14),
      frameMaterial,
      topics,
      frameTint,
      { rotationY: 0 }
    );
    addFamily(
      extrudeFlat(THREE, starShape2(THREE, 12, 1.72, 1.1, Math.PI / 12), 0.08),
      frameMaterial,
      topics,
      () => nodeTheme.topicInner,
      { y: (node) => bodyY(node) + 0.15, scale: 0.98, rotationY: Math.PI / 12 }
    );

    // Reports / milestones — layered eight-point court star with a raised crown.
    addFamily(
      extrudeFlat(THREE, starShape2(THREE, 8, 2.42, 1.32, Math.PI / 8), 0.16),
      frameMaterial,
      reports,
      frameTint,
      { rotationY: Math.PI / 8 }
    );
    if (reports.length > 0) {
      const crownGeometry = new THREE.ShapeGeometry(petalGeometryShape2(THREE));
      const crown = new THREE.InstancedMesh(crownGeometry, frameMaterial, reports.length * 8);
      let instance = 0;
      for (const node of reports) {
        for (let petal = 0; petal < 8; petal += 1) {
          const angle = (petal / 8) * Math.PI * 2 + Math.PI / 8;
          const radius = 1.92 * NODE_SCALE;
          dummy.position.set(
            node.position.x + Math.cos(angle) * radius,
            node.position.y + 0.62,
            node.position.z + Math.sin(angle) * radius
          );
          dummy.rotation.set(0, Math.PI / 2 - angle, 0);
          dummy.scale.set(0.3 * NODE_SCALE, 0.27 * NODE_SCALE, 1);
          dummy.updateMatrix();
          crown.setMatrixAt(instance, dummy.matrix);
          crown.setColorAt(
            instance,
            applyNodeTone(node, petal % 2 === 0 ? nodeTheme.reportCrownA : nodeTheme.reportCrownB)
          );
          instance += 1;
        }
      }
      crown.instanceMatrix.needsUpdate = true;
      if (crown.instanceColor) crown.instanceColor.needsUpdate = true;
      dataRoot.add(crown);
    }

    // Papers / documents — an open folded-page spread on an octagonal frame.
    addFamily(
      extrudeFlat(THREE, ringShape2(THREE, 8, 1.86, 1.38), 0.1),
      frameMaterial,
      papers,
      () => nodeTheme.paperTint,
      { rotationY: Math.PI / 8 }
    );
    if (papers.length > 0) {
      const pageGeometry = makePageGeometry(THREE);
      const pageTexture = makePageTexture(THREE);
      const pageMaterial = new THREE.MeshStandardMaterial({
        map: pageTexture,
        color: 0xffffff,
        roughness: 0.42,
        metalness: 0.08,
        emissive: new THREE.Color(nodeTheme.silkEmissive),
        emissiveIntensity: nodeTheme.silkEmissiveIntensity,
        side: THREE.DoubleSide
      });
      const pages = new THREE.InstancedMesh(pageGeometry, pageMaterial, papers.length);
      papers.forEach((node, index) => {
        dummy.position.set(node.position.x, node.position.y + 0.7, node.position.z + 0.12);
        dummy.rotation.set(-0.82, 0, 0);
        dummy.scale.setScalar((node.shared ? 0.86 : 0.8) * NODE_SCALE);
        dummy.updateMatrix();
        pages.setMatrixAt(index, dummy.matrix);
        color.set("#ffffff");
        if (node.targetArchived) color.lerp(muted, 0.45);
        if (!focusMatches(node)) color.lerp(muted, 0.42);
        pages.setColorAt(index, color);
      });
      pages.instanceMatrix.needsUpdate = true;
      if (pages.instanceColor) pages.instanceColor.needsUpdate = true;
      dataRoot.add(pages);
    }

    // Topics / findings — floral Khataei rosette with a raised petal ring.
    addFamily(
      extrudeFlat(THREE, flowerShape2(THREE, 8, 2.05, 0.86), 0.12),
      frameMaterial,
      findings,
      frameTint,
      { rotationY: 0 }
    );
    if (findings.length > 0) {
      const petalGeometry = new THREE.ShapeGeometry(petalGeometryShape2(THREE));
      const petals = new THREE.InstancedMesh(petalGeometry, silkMaterial, findings.length * 8);
      let instance = 0;
      const flatQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      const spin = new THREE.Quaternion();
      for (const node of findings) {
        const baseColor = new THREE.Color(
          journeyPathColor(node.participants[0]?.colorKey ?? "slate", resolvedTheme)
        ).lerp(ivory, 0.25);
        for (let petal = 0; petal < 8; petal += 1) {
          const angle = (petal / 8) * Math.PI * 2;
          dummy.position.set(
            node.position.x + Math.cos(angle) * 0.96 * NODE_SCALE,
            node.position.y + 0.22,
            node.position.z + Math.sin(angle) * 0.96 * NODE_SCALE
          );
          spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
          dummy.quaternion.copy(spin).multiply(flatQuat);
          dummy.scale.set(0.34 * NODE_SCALE, 0.3 * NODE_SCALE, 1);
          dummy.updateMatrix();
          petals.setMatrixAt(instance, dummy.matrix);
          color.copy(baseColor).lerp(gold, petal % 2 === 0 ? 0.28 : 0.05);
          if (node.targetArchived) color.lerp(muted, 0.42);
          if (!focusMatches(node)) color.lerp(muted, 0.42);
          petals.setColorAt(instance, color);
          instance += 1;
        }
      }
      petals.instanceMatrix.needsUpdate = true;
      if (petals.instanceColor) petals.instanceColor.needsUpdate = true;
      dataRoot.add(petals);
    }

    // Tasks — compact instrument-like hexagonal frame with a status glyph.
    addFamily(
      extrudeFlat(THREE, ringShape2(THREE, 6, 1.42, 0.9), 0.12),
      frameMaterial,
      tasks,
      frameTint,
      { rotationY: 0 }
    );
    addFamily(
      extrudeFlat(THREE, polygonShape2(THREE, 6, 0.86), 0.06),
      frameMaterial,
      tasks,
      (node) => (node.status === "COMPLETED" ? nodeTheme.taskCompleted : nodeTheme.taskOther),
      { y: (node) => bodyY(node) + 0.14, scale: 0.94, rotationY: 0 }
    );
    const taskStatuses: JourneyNodeStatusValue[] = [
      "ACTIVE",
      "PLANNED",
      "COMPLETED",
      "BLOCKED",
      "ABANDONED"
    ];
    for (const status of taskStatuses) {
      const list = tasks.filter((node) => node.status === status);
      if (list.length === 0) continue;
      let glyphGeometry: ThreeNS.BufferGeometry;
      if (status === "ACTIVE") {
        glyphGeometry = extrudeFlat(THREE, polygonShape2(THREE, 4, 0.44), 0.09);
      } else if (status === "COMPLETED") {
        glyphGeometry = extrudeFlat(THREE, checkShape2(THREE), 0.09);
      } else if (status === "BLOCKED") {
        glyphGeometry = extrudeFlat(THREE, plusShape2(THREE), 0.08);
        glyphGeometry.rotateY(Math.PI / 4);
      } else {
        glyphGeometry = extrudeFlat(THREE, ringShape2(THREE, 4, 0.52, 0.29), 0.06);
      }
      const glyphMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.32,
        emissive: new THREE.Color(nodeTheme.frameEmissive),
        emissiveIntensity: nodeTheme.frameEmissiveIntensity * 1.4,
        side: THREE.DoubleSide
      });
      const glyphs = new THREE.InstancedMesh(glyphGeometry, glyphMaterial, list.length);
      list.forEach((node, index) => {
        dummy.position.set(node.position.x, node.position.y + 0.02, node.position.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar((node.shared ? 1.04 : 1) * NODE_SCALE);
        dummy.updateMatrix();
        glyphs.setMatrixAt(index, dummy.matrix);
        glyphs.setColorAt(index, applyNodeTone(node, nodeTheme.statusAccent[status]));
      });
      glyphs.instanceMatrix.needsUpdate = true;
      if (glyphs.instanceColor) glyphs.instanceColor.needsUpdate = true;
      dataRoot.add(glyphs);
    }

    // Websites / external sources — diamond cartouche frame with four corner
    // studs, distinct from the octagonal paper spread and hexagonal task frame.
    addFamily(
      extrudeFlat(THREE, ringShape2(THREE, 4, 2.02, 1.34), 0.13),
      frameMaterial,
      websites,
      frameTint,
      { rotationY: 0 }
    );
    addFamily(
      extrudeFlat(THREE, polygonShape2(THREE, 4, 1.12), 0.07),
      frameMaterial,
      websites,
      () => nodeTheme.websiteInner,
      { y: (node) => bodyY(node) + 0.14, scale: 0.94, rotationY: 0 }
    );
    if (websites.length > 0) {
      const websiteStuds = new THREE.InstancedMesh(
        new THREE.OctahedronGeometry(0.17, 0),
        silkMaterial,
        websites.length * 4
      );
      let instance = 0;
      for (const node of websites) {
        for (let corner = 0; corner < 4; corner += 1) {
          const angle = (corner / 4) * Math.PI * 2 + Math.PI / 4;
          const radius = 1.78 * NODE_SCALE;
          dummy.position.set(
            node.position.x + Math.cos(angle) * radius,
            node.position.y + 0.25,
            node.position.z + Math.sin(angle) * radius
          );
          dummy.rotation.set(0, -angle, Math.PI / 4);
          dummy.scale.setScalar(NODE_SCALE * 0.9);
          dummy.updateMatrix();
          websiteStuds.setMatrixAt(instance, dummy.matrix);
          color.set(corner % 2 === 0 ? nodeTheme.websiteStudA : nodeTheme.websiteStudB);
          if (node.targetArchived) color.lerp(muted, 0.42);
          if (!focusMatches(node)) color.lerp(muted, 0.42);
          websiteStuds.setColorAt(instance, color);
          instance += 1;
        }
      }
      websiteStuds.instanceMatrix.needsUpdate = true;
      if (websiteStuds.instanceColor) websiteStuds.instanceColor.needsUpdate = true;
      dataRoot.add(websiteStuds);
    }

    // Status seals — a non-colour journey-state cue on every node plinth:
    // diamond (active), hollow diamond (planned), check (completed),
    // plus (blocked), bar (abandoned). Colour remains a secondary channel.
    const sealMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.34,
      emissive: new THREE.Color(nodeTheme.frameEmissive),
      emissiveIntensity: nodeTheme.frameEmissiveIntensity * 1.2,
      side: THREE.DoubleSide
    });
    for (const status of taskStatuses) {
      const list = nodes.filter((node) => node.status === status);
      if (list.length === 0) continue;
      let sealGeometry: ThreeNS.BufferGeometry;
      let sealScale = 0.82;
      if (status === "ACTIVE") {
        sealGeometry = extrudeFlat(THREE, polygonShape2(THREE, 4, 0.46, Math.PI / 4), 0.06);
      } else if (status === "PLANNED") {
        sealGeometry = extrudeFlat(THREE, ringShape2(THREE, 4, 0.48, 0.26, Math.PI / 4), 0.05);
      } else if (status === "COMPLETED") {
        sealGeometry = extrudeFlat(THREE, checkShape2(THREE), 0.06);
        sealScale = 0.54;
      } else if (status === "BLOCKED") {
        sealGeometry = extrudeFlat(THREE, plusShape2(THREE), 0.05);
        sealScale = 0.7;
      } else {
        sealGeometry = new THREE.BoxGeometry(0.52, 0.05, 0.14);
      }
      const seals = new THREE.InstancedMesh(sealGeometry, sealMaterial, list.length);
      list.forEach((node, index) => {
        dummy.position.set(
          node.position.x,
          node.position.y + 0.25,
          node.position.z + 0.96 * NODE_SCALE
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(sealScale * NODE_SCALE);
        dummy.updateMatrix();
        seals.setMatrixAt(index, dummy.matrix);
        seals.setColorAt(index, applyNodeTone(node, nodeTheme.statusAccent[status]));
      });
      seals.instanceMatrix.needsUpdate = true;
      if (seals.instanceColor) seals.instanceColor.needsUpdate = true;
      dataRoot.add(seals);
    }

    /* --------------------------- gems and aura ------------------------------ */
    const gemGeometry = new THREE.IcosahedronGeometry(0.6, 1);
    const gems = new THREE.InstancedMesh(gemGeometry, gemMaterial, Math.max(nodes.length, 1));
    gems.count = nodes.length;
    gems.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const glowSizes = new Float32Array(nodes.length);
    const glowColors = new Float32Array(nodes.length * 3);
    const STATUS_GLOW: Record<JourneyNodeStatusValue, number> = {
      ACTIVE: 1.32,
      COMPLETED: 1.12,
      PLANNED: 0.86,
      BLOCKED: 1.02,
      ABANDONED: 0.46
    };
    nodes.forEach((node, index) => {
      const spec = GEM_SPEC[node.entityType];
      const zOffset = node.entityType === "PAPER" ? 0.52 * NODE_SCALE : 0;
      dummy.position.set(
        node.position.x,
        node.position.y + spec.lift + 0.1,
        node.position.z + zOffset
      );
      dummy.rotation.set(0.38, index * 0.62, 0.12);
      dummy.scale.setScalar(
        spec.scale *
          NODE_SCALE *
          (node.shared ? 1.1 : 1) *
          (node.status === "ABANDONED" ? 0.86 : 1)
      );
      dummy.updateMatrix();
      gems.setMatrixAt(index, dummy.matrix);
      color.set(
        journeyPathColor(node.participants[0]?.colorKey ?? "slate", resolvedTheme)
      );
      if (node.shared) color.lerp(ivory, 0.26);
      if (node.status === "ABANDONED") color.lerp(muted, 0.58);
      if (node.targetArchived) color.lerp(muted, 0.55);
      if (!focusMatches(node)) color.lerp(muted, 0.5);
      gems.setColorAt(index, color);
      const typeBoost = node.entityType === "TOPIC" ? 1.45 : node.entityType === "REPORT" ? 1.15 : 1;
      const focusGlow = focusMatches(node) ? 1 : 0.46;
      glowSizes[index] =
        (node.shared ? 15.2 : 10.4) *
        STATUS_GLOW[node.status] *
        typeBoost *
        focusGlow *
        (node.targetArchived ? 0.5 : 1);
      glowColors[index * 3] = color.r;
      glowColors[index * 3 + 1] = color.g;
      glowColors[index * 3 + 2] = color.b;
    });
    gems.instanceMatrix.needsUpdate = true;
    if (gems.instanceColor) gems.instanceColor.needsUpdate = true;
    // Picking uses a generous invisible proxy so tall node families stay easy
    // to select at overview scale.
    const pickGeometry = new THREE.SphereGeometry(1.75, 8, 6);
    const pickMesh = new THREE.InstancedMesh(
      pickGeometry,
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false
      }),
      Math.max(nodes.length, 1)
    );
    pickMesh.count = nodes.length;
    pickMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    nodes.forEach((node, index) => {
      dummy.position.set(node.position.x, node.position.y + 0.45, node.position.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(
        ((node.shared ? 1.22 : 1) *
          (node.entityType === "TOPIC" ? 1.18 : node.entityType === "REPORT" ? 1.08 : 1)) *
          NODE_SCALE
      );
      dummy.updateMatrix();
      pickMesh.setMatrixAt(index, dummy.matrix);
    });
    pickMesh.instanceMatrix.needsUpdate = true;
    pickMesh.userData.nodeKeys = nodes.map((node) => node.key);
    nodeMeshRef.current = pickMesh;
    nodeKeysRef.current = nodes.map((node) => node.key);
    dataRoot.add(gems, pickMesh);

    // Soft discovery aura around every resource, one additive points draw.
    if (nodes.length > 0) {
      const glowGeometry = new THREE.BufferGeometry();
      const positions = new Float32Array(nodes.length * 3);
      nodes.forEach((node, index) => {
        positions[index * 3] = node.position.x;
        positions[index * 3 + 1] = node.position.y + 0.5;
        positions[index * 3 + 2] = node.position.z;
      });
      glowGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      glowGeometry.setAttribute("aColor", new THREE.BufferAttribute(glowColors, 3));
      glowGeometry.setAttribute("aSize", new THREE.BufferAttribute(glowSizes, 1));
      const glowMaterial = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: engine.glowTexture } },
        vertexShader: `
          attribute vec3 aColor;
          attribute float aSize;
          varying vec3 vColor;
          void main() {
            vColor = aColor;
            vec4 view = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(aSize * (240.0 / max(16.0, -view.z)), 3.0, 52.0);
            gl_Position = projectionMatrix * view;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          varying vec3 vColor;
          void main() {
            vec4 sprite = texture2D(uMap, gl_PointCoord);
            gl_FragColor = vec4(vColor * sprite.rgb, sprite.a * 0.68);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      dataRoot.add(new THREE.Points(glowGeometry, glowMaterial));
    }

    /* ---------------------- shared rings and silk ports --------------------- */
    const sharedNodes = nodes.filter((node) => node.shared);
    if (sharedNodes.length > 0) {
      const sharedMaterial = new THREE.MeshStandardMaterial({
        color: new THREE.Color(nodeTheme.ivory),
        emissive: new THREE.Color(nodeTheme.frameEmissive),
        emissiveIntensity: 0.42,
        roughness: 0.36,
        metalness: 0.5
      });
      const sharedRings = new THREE.InstancedMesh(
        new THREE.TorusGeometry(1, 0.034, 6, 64),
        sharedMaterial,
        sharedNodes.length * 2
      );
      sharedNodes.forEach((node, index) => {
        for (let ringIndex = 0; ringIndex < 2; ringIndex += 1) {
          dummy.position.set(
            node.position.x,
            node.position.y - 0.12 + ringIndex * 0.22,
            node.position.z
          );
          dummy.rotation.set(Math.PI / 2, 0, ringIndex * 0.35);
          dummy.scale.setScalar((2.42 + ringIndex * 0.28) * NODE_SCALE);
          dummy.updateMatrix();
          sharedRings.setMatrixAt(index * 2 + ringIndex, dummy.matrix);
        }
      });
      sharedRings.instanceMatrix.needsUpdate = true;
      dataRoot.add(sharedRings);

      const portEntries: Array<{
        node: AtlasNode;
        angle: number;
        color: string;
        colorKey: keyof typeof PATH_THREAD_PATTERNS;
      }> = [];
      for (const node of sharedNodes) {
        const participants = node.participants;
        participants.forEach((participant, index) => {
          const angle =
            ((hashString(node.key) % 628) / 100) +
            (index / Math.max(participants.length, 1)) * Math.PI * 2;
          portEntries.push({
            node,
            angle,
            color: journeyPathColor(participant.colorKey, resolvedTheme),
            colorKey: participant.colorKey
          });
        });
      }
      if (portEntries.length > 0) {
        const portMaterial = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.26,
          metalness: 0.38,
          emissive: new THREE.Color(nodeTheme.silkEmissive),
          emissiveIntensity: 0.72,
          flatShading: true
        });
        const portRings = new THREE.InstancedMesh(
          new THREE.TorusGeometry(0.43, 0.05, 6, 30),
          portMaterial,
          portEntries.length
        );
        const sockets = new THREE.InstancedMesh(
          new THREE.TorusGeometry(0.46, 0.035, 5, 30),
          sharedMaterial,
          portEntries.length
        );
        const portGroups = new Map<number, typeof portEntries>();
        portEntries.forEach((entry, index) => {
          const radius = 2.92 * NODE_SCALE;
          const x = entry.node.position.x + Math.cos(entry.angle) * radius;
          const z = entry.node.position.z + Math.sin(entry.angle) * radius;
          const portDim = focusMatches(entry.node) ? 1 : 0.45;
          color.set(entry.color);
          color.lerp(gold, 0.1);
          if (portDim < 1) color.lerp(muted, 1 - portDim);

          dummy.position.set(x, entry.node.position.y - 0.04, z);
          dummy.rotation.set(Math.PI / 2, 0, 0);
          dummy.scale.setScalar(NODE_SCALE);
          dummy.updateMatrix();
          portRings.setMatrixAt(index, dummy.matrix);
          portRings.setColorAt(index, color);

          dummy.position.set(x, entry.node.position.y - 0.08, z);
          dummy.rotation.set(Math.PI / 2, 0, 0);
          dummy.scale.setScalar(NODE_SCALE);
          dummy.updateMatrix();
          sockets.setMatrixAt(index, dummy.matrix);

          const pattern = PATH_THREAD_PATTERNS[entry.colorKey] ?? 0;
          const group = portGroups.get(pattern);
          if (group) group.push(entry);
          else portGroups.set(pattern, [entry]);
        });
        portRings.instanceMatrix.needsUpdate = true;
        if (portRings.instanceColor) portRings.instanceColor.needsUpdate = true;
        sockets.instanceMatrix.needsUpdate = true;
        dataRoot.add(portRings, sockets);

        // Each stitch pattern owns a distinct bead silhouette so shared ports
        // remain distinguishable without relying on colour alone.
        for (const [pattern, entries] of portGroups) {
          const beads = new THREE.InstancedMesh(
            portGeometry(THREE, pattern),
            portMaterial,
            entries.length
          );
          entries.forEach((entry, index) => {
            const radius = 2.92 * NODE_SCALE;
            const x = entry.node.position.x + Math.cos(entry.angle) * radius;
            const z = entry.node.position.z + Math.sin(entry.angle) * radius;
            const portDim = focusMatches(entry.node) ? 1 : 0.45;
            dummy.position.set(x, entry.node.position.y + 0.11, z);
            dummy.rotation.set(0.2, entry.angle, Math.PI / 4);
            dummy.scale.setScalar(NODE_SCALE * portShapeScale(pattern));
            dummy.updateMatrix();
            beads.setMatrixAt(index, dummy.matrix);
            color.set(entry.color);
            color.lerp(gold, 0.1);
            if (portDim < 1) color.lerp(muted, 1 - portDim);
            beads.setColorAt(index, color);
          });
          beads.instanceMatrix.needsUpdate = true;
          if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
          dataRoot.add(beads);
        }
      }
    }

    /* ------------------------- close-up node micro layer -------------------- */
    const nodeMicro = new THREE.Group();
    nodeMicro.name = "node-micro";
    nodeMicro.visible = false;
    if (nodes.length > 0) {
      const microRingMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: resolvedTheme === "light" ? 0.5 : 0.34,
        blending:
          resolvedTheme === "light" ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      });
      const microBeadMaterial = silkMaterial.clone();
      microBeadMaterial.color.set(0xffffff);
      microBeadMaterial.transparent = true;
      microBeadMaterial.depthWrite = false;
      const microGoldMaterial = new THREE.MeshStandardMaterial({
        color: nodeTheme.gold,
        roughness: 0.3,
        metalness: 0.58,
        emissive: new THREE.Color(nodeTheme.frameEmissive),
        emissiveIntensity: 0.42,
        transparent: true,
        depthWrite: false
      });
      const microRings = new THREE.InstancedMesh(
        new THREE.TorusGeometry(1, 0.022, 5, 56),
        microRingMaterial,
        nodes.length
      );
      const beadsPerNode = 8;
      const microBeads = new THREE.InstancedMesh(
        new THREE.OctahedronGeometry(0.1, 0),
        microBeadMaterial,
        nodes.length * beadsPerNode
      );
      let beadInstance = 0;
      nodes.forEach((node, index) => {
        const familyRadius =
          node.entityType === "TOPIC"
            ? 2.62
            : node.entityType === "REPORT"
              ? 2.7
              : node.entityType === "PAPER"
                ? 2.08
                : node.entityType === "FINDING"
                  ? 2.28
                  : 1.78;
        const radius = familyRadius * NODE_SCALE * (node.shared ? 1.12 : 1);
        dummy.position.set(node.position.x, node.position.y - 0.1, node.position.z);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.scale.setScalar(radius);
        dummy.updateMatrix();
        microRings.setMatrixAt(index, dummy.matrix);
        color.set(
          journeyPathColor(node.participants[0]?.colorKey ?? "slate", resolvedTheme)
        );
        if (!focusMatches(node)) color.lerp(muted, 0.55);
        if (node.targetArchived) color.lerp(muted, 0.55);
        microRings.setColorAt(index, color);

        for (let bead = 0; bead < beadsPerNode; bead += 1) {
          const angle = (bead / beadsPerNode) * Math.PI * 2 + index * 0.37;
          const beadRadius = radius + 0.3 * NODE_SCALE;
          dummy.position.set(
            node.position.x + Math.cos(angle) * beadRadius,
            node.position.y + 0.02,
            node.position.z + Math.sin(angle) * beadRadius
          );
          dummy.rotation.set(0, angle, Math.PI / 4);
          dummy.scale.setScalar(NODE_SCALE * 0.92);
          dummy.scale.y *= 1.8;
          dummy.updateMatrix();
          microBeads.setMatrixAt(beadInstance, dummy.matrix);
          color.set(
            bead % 3 === 0
              ? nodeTheme.reportCrownA
              : journeyPathColor(node.participants[0]?.colorKey ?? "slate", resolvedTheme)
          );
          if (!focusMatches(node)) color.lerp(muted, 0.5);
          microBeads.setColorAt(beadInstance, color);
          beadInstance += 1;
        }
      });
      microRings.instanceMatrix.needsUpdate = true;
      if (microRings.instanceColor) microRings.instanceColor.needsUpdate = true;
      microBeads.instanceMatrix.needsUpdate = true;
      if (microBeads.instanceColor) microBeads.instanceColor.needsUpdate = true;
      nodeMicro.add(microRings, microBeads);

      // Family-specific close-range detail: topic star beads, milestone crown
      // finials and finding pistils. Only visible in the micro LOD band.
      if (topics.length > 0) {
        const topicBeads = new THREE.InstancedMesh(
          new THREE.OctahedronGeometry(0.085, 0),
          microGoldMaterial,
          topics.length * 12
        );
        let instance = 0;
        for (const node of topics) {
          for (let bead = 0; bead < 12; bead += 1) {
            const angle = (bead / 12) * Math.PI * 2;
            const radius = 2.34 * NODE_SCALE;
            dummy.position.set(
              node.position.x + Math.cos(angle) * radius,
              node.position.y + 0.26,
              node.position.z + Math.sin(angle) * radius
            );
            dummy.rotation.set(0, angle, Math.PI / 4);
            dummy.scale.setScalar(NODE_SCALE);
            dummy.updateMatrix();
            topicBeads.setMatrixAt(instance, dummy.matrix);
            color.set(bead % 2 === 0 ? nodeTheme.reportCrownA : nodeTheme.gold);
            topicBeads.setColorAt(instance, color);
            instance += 1;
          }
        }
        topicBeads.instanceMatrix.needsUpdate = true;
        if (topicBeads.instanceColor) topicBeads.instanceColor.needsUpdate = true;
        nodeMicro.add(topicBeads);
      }
      if (reports.length > 0) {
        const finials = new THREE.InstancedMesh(
          new THREE.ConeGeometry(0.08, 0.3, 4),
          microGoldMaterial,
          reports.length * 8
        );
        let instance = 0;
        for (const node of reports) {
          for (let point = 0; point < 8; point += 1) {
            const angle = (point / 8) * Math.PI * 2 + Math.PI / 8;
            const radius = 2.42 * NODE_SCALE;
            dummy.position.set(
              node.position.x + Math.cos(angle) * radius,
              node.position.y + 0.74,
              node.position.z + Math.sin(angle) * radius
            );
            dummy.rotation.set(0, -angle, 0);
            dummy.scale.setScalar(NODE_SCALE);
            dummy.updateMatrix();
            finials.setMatrixAt(instance, dummy.matrix);
            color.set(point % 2 === 0 ? nodeTheme.reportCrownA : nodeTheme.gold);
            finials.setColorAt(instance, color);
            instance += 1;
          }
        }
        finials.instanceMatrix.needsUpdate = true;
        if (finials.instanceColor) finials.instanceColor.needsUpdate = true;
        nodeMicro.add(finials);
      }
      if (findings.length > 0) {
        const pistils = new THREE.InstancedMesh(
          new THREE.TorusGeometry(0.32, 0.038, 5, 24),
          microGoldMaterial,
          findings.length
        );
        findings.forEach((node, index) => {
          dummy.position.set(node.position.x, node.position.y + 0.36, node.position.z);
          dummy.rotation.set(Math.PI / 2, 0, 0);
          dummy.scale.setScalar(NODE_SCALE);
          dummy.updateMatrix();
          pistils.setMatrixAt(index, dummy.matrix);
        });
        pistils.instanceMatrix.needsUpdate = true;
        nodeMicro.add(pistils);
      }
    }
    dataRoot.add(nodeMicro);

    /* -------------------------- woven research threads ---------------------- */
    if (edges.length > 0) {
      const positions: number[] = [];
      const underPositions: number[] = [];
      const colors: number[] = [];
      const alongs: number[] = [];
      const sides: number[] = [];
      const patterns: number[] = [];
      const seeds: number[] = [];
      const lives: number[] = [];
      const focuses: number[] = [];
      const pathIndices: number[] = [];
      const indices: number[] = [];
      const underIndices: number[] = [];
      const facePathIds: string[] = [];
      const LIFE_BY_STATUS: Record<JourneyNodeStatusValue, number> = {
        ACTIVE: 1,
        COMPLETED: 0.8,
        PLANNED: 0.78,
        BLOCKED: 0.86,
        ABANDONED: 0.42
      };

      for (const edge of edges) {
        const fromNode = nodeMap.get(edge.fromKey);
        const toNode = nodeMap.get(edge.toKey);
        if (!fromNode || !toNode) continue;
        const from = nodePortPosition(THREE, fromNode, edge.pathId, toNode.position);
        const to = nodePortPosition(THREE, toNode, edge.pathId, fromNode.position);
        const samples = edgeSamples(THREE, from, to, 32);
        const distances: number[] = [0];
        for (let index = 1; index < samples.length; index += 1) {
          distances.push(distances[index - 1]! + samples[index]!.distanceTo(samples[index - 1]!));
        }
        const total = Math.max(distances[distances.length - 1]!, 0.001);
        const seed = (hashString(edge.id) % 1000) / 1000;
        const pattern = PATH_THREAD_PATTERNS[edge.colorKey] ?? 0;
        const pathIndex = pathOrder.get(edge.pathId) ?? 0;
        const life = Math.max(
          LIFE_BY_STATUS[fromNode.status] ?? 0.8,
          LIFE_BY_STATUS[toNode.status] ?? 0.8
        );
        const focus = focusedPathId == null || focusedPathId === edge.pathId ? 1 : 0;
        color.set(journeyPathColor(edge.colorKey, resolvedTheme));

        // Dark cloth underlay keeps each thread delicate but legible, and is
        // also the invisible-width hit target for path hover / selection.
        const underStart = underPositions.length / 3;
        samples.forEach((sample, index) => {
          const previous = samples[Math.max(0, index - 1)]!;
          const next = samples[Math.min(samples.length - 1, index + 1)]!;
          const tangent = next.clone().sub(previous);
          if (tangent.lengthSq() < 0.0001) tangent.set(0, 0, 1);
          tangent.normalize();
          const side = tangent.clone().cross(new THREE.Vector3(0, 1, 0));
          if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
          side.normalize().multiplyScalar(0.4);
          for (const direction of [-1, 1]) {
            underPositions.push(
              sample.x + side.x * direction,
              sample.y - 0.11,
              sample.z + side.z * direction
            );
          }
          if (index < samples.length - 1) {
            const offset = underStart + index * 2;
            underIndices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
            facePathIds.push(edge.pathId, edge.pathId);
          }
        });

        // Three braided silk strands per canonical edge. Each strand has a
        // raised crest vertex, so the thread catches light like a fibre rather
        // than a flat neon ribbon. Tapering ties each strand into its port.
        for (const strand of [-1, 0, 1]) {
          const startVertex = positions.length / 3;
          samples.forEach((sample, index) => {
            const previous = samples[Math.max(0, index - 1)]!;
            const next = samples[Math.min(samples.length - 1, index + 1)]!;
            const tangent = next.clone().sub(previous);
            if (tangent.lengthSq() < 0.0001) tangent.set(0, 0, 1);
            tangent.normalize();
            const side = tangent.clone().cross(new THREE.Vector3(0, 1, 0));
            if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
            side.normalize();
            const along = distances[index]! / total;
            const taper =
              smoothstepRange(0, 0.075, along) * smoothstepRange(0, 0.075, 1 - along);
            const weavePhase = along * Math.PI * 2 * 4.25 + strand * 2.05 + seed * 6.28;
            const weaveOffset = Math.sin(weavePhase) * 0.062 * taper;
            const lift = Math.sin(weavePhase * 0.9 + 1.2) * 0.05 * taper;
            const strandCenter = strand * 0.135 * taper + weaveOffset;
            const halfWidth = 0.022 + 0.082 * taper;
            const crestLift = 0.032 * taper;

            // left edge (-1), raised crest (0), right edge (+1)
            const lateralValues = [strandCenter - halfWidth, strandCenter, strandCenter + halfWidth];
            const sideValues = [-1, 0, 1];
            const verticalOffsets = [-0.014 * taper, crestLift, -0.014 * taper];
            for (let vertex = 0; vertex < 3; vertex += 1) {
              const lateral = lateralValues[vertex]!;
              positions.push(
                sample.x + side.x * lateral,
                sample.y + lift + verticalOffsets[vertex]!,
                sample.z + side.z * lateral
              );
              colors.push(color.r, color.g, color.b);
              alongs.push(along);
              sides.push(sideValues[vertex]!);
              patterns.push(pattern);
              seeds.push(seed);
              lives.push(life);
              focuses.push(focus);
              pathIndices.push(pathIndex);
            }
            if (index < samples.length - 1) {
              const offset = startVertex + index * 3;
              indices.push(
                offset, offset + 1, offset + 4,
                offset, offset + 4, offset + 3,
                offset + 1, offset + 2, offset + 5,
                offset + 1, offset + 5, offset + 4
              );
            }
          });
        }
      }

      if (positions.length > 0) {
        const underGeometry = new THREE.BufferGeometry();
        underGeometry.setAttribute("position", new THREE.Float32BufferAttribute(underPositions, 3));
        underGeometry.setIndex(underIndices);
        underGeometry.computeBoundingSphere();

        const ribbonGeometry = new THREE.BufferGeometry();
        ribbonGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        ribbonGeometry.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
        ribbonGeometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(alongs, 1));
        ribbonGeometry.setAttribute("aSide", new THREE.Float32BufferAttribute(sides, 1));
        ribbonGeometry.setAttribute("aPattern", new THREE.Float32BufferAttribute(patterns, 1));
        ribbonGeometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));
        ribbonGeometry.setAttribute("aLife", new THREE.Float32BufferAttribute(lives, 1));
        ribbonGeometry.setAttribute("aFocus", new THREE.Float32BufferAttribute(focuses, 1));
        ribbonGeometry.setAttribute(
          "aPathIndex",
          new THREE.Float32BufferAttribute(pathIndices, 1)
        );
        ribbonGeometry.setIndex(indices);
        ribbonGeometry.computeBoundingSphere();

        const uniforms: EdgeUniforms = {
          uTime: { value: 0 },
          uMotion: { value: reducedMotionRef.current ? 0 : 1 },
          uHoverPath: { value: -1 },
          uHasHover: { value: 0 }
        };
        const ribbonMaterial = new THREE.ShaderMaterial({
          uniforms: {
            ...uniforms,
            uHasFocus: { value: focusedPathId != null ? 1 : 0 }
          },
          vertexShader: `
            attribute vec3 aColor;
            attribute float aAlong;
            attribute float aSide;
            attribute float aPattern;
            attribute float aSeed;
            attribute float aLife;
            attribute float aFocus;
            attribute float aPathIndex;
            varying vec3 vColor;
            varying float vAlong;
            varying float vSide;
            varying float vPattern;
            varying float vSeed;
            varying float vLife;
            varying float vFocus;
            varying float vPathIndex;
            void main() {
              vColor = aColor;
              vAlong = aAlong;
              vSide = aSide;
              vPattern = aPattern;
              vSeed = aSeed;
              vLife = aLife;
              vFocus = aFocus;
              vPathIndex = aPathIndex;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uMotion;
            uniform float uHasFocus;
            uniform float uHoverPath;
            uniform float uHasHover;
            varying vec3 vColor;
            varying float vAlong;
            varying float vSide;
            varying float vPattern;
            varying float vSeed;
            varying float vLife;
            varying float vFocus;
            varying float vPathIndex;

            float stitchPattern(float pattern, float along, float side, float seed) {
              float v = along * 18.0 + seed * 2.0;
              if (pattern < 0.5) return 0.68 + 0.32 * sin(along * 96.0 + side * 1.2);
              if (pattern < 1.5) return smoothstep(0.24, 0.4, abs(fract(v) - 0.5) * 2.0);
              if (pattern < 2.5) return smoothstep(0.12, 0.3, sin(v * 6.2831));
              if (pattern < 3.5) return 0.55 + 0.45 * step(0.0, sin((v + abs(side) * 0.8) * 3.14159));
              if (pattern < 4.5) return 0.58 + 0.42 * smoothstep(0.38, 0.5, abs(fract(v * 0.75 + side * 0.12) - 0.5) * 2.0);
              if (pattern < 5.5) return 0.72 + 0.28 * sin((along * 26.0 + abs(side) * 1.4) * 6.2831);
              if (pattern < 6.5) return smoothstep(0.18, 0.32, abs(fract(along * 12.0 + abs(side) * 0.25) - 0.5) * 2.0);
              return 0.62 + 0.38 * sin((along * 20.0 + side) * 3.14159);
            }

            void main() {
              float across = abs(vSide);
              float crest = exp(-across * across * 3.6);
              float core = smoothstep(0.95, 0.12, across);
              float stitch = clamp(stitchPattern(vPattern, vAlong, vSide, vSeed), 0.0, 1.0);
              float flow = sin((vAlong * 4.0 - uTime * 0.17 + vSeed * 6.2831) * 6.2831);
              float pulse = smoothstep(0.9, 1.0, flow) * uMotion * smoothstep(0.55, 1.0, vLife);
              float focusMul = mix(1.0, mix(0.34, 1.0, vFocus), uHasFocus);
              float hoverMatch = 1.0 - step(0.05, abs(vPathIndex - uHoverPath));
              float hoverMul = mix(1.0, mix(0.52, 1.24, hoverMatch), uHasHover);
              float emphasis = focusMul * hoverMul;
              float lifeMul = mix(0.64, 1.0, vLife);
              vec3 threadColor = vColor * (0.68 + 0.18 * stitch + 0.2 * crest + 0.14 * pulse)
                * lifeMul * emphasis * 0.82;
              float alpha = (0.44 + 0.24 * crest + 0.12 * core + 0.12 * pulse)
                * (0.82 + 0.18 * stitch) * lifeMul;
              alpha *= clamp(emphasis, 0.0, 1.0);
              gl_FragColor = vec4(threadColor, clamp(alpha, 0.0, 1.0));
            }
          `,
          transparent: true,
          depthWrite: false,
          blending: THREE.NormalBlending,
          side: THREE.DoubleSide
        });
        const underlay = new THREE.Mesh(
          underGeometry,
          new THREE.MeshBasicMaterial({
            color: nodeTheme.threadUnderlayColor,
            transparent: true,
            opacity: nodeTheme.threadUnderlayOpacity,
            depthWrite: false,
            side: THREE.DoubleSide
          })
        );
        underlay.renderOrder = 3;
        underlay.frustumCulled = false;
        underlay.userData.facePathIds = facePathIds;
        edgePickMeshRef.current = underlay;
        const ribbon = new THREE.Mesh(ribbonGeometry, ribbonMaterial);
        ribbon.renderOrder = 4;
        ribbon.frustumCulled = false;
        dataRoot.add(underlay, ribbon);
        edgeUniformsRef.current = uniforms;
      }
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, focusedPathId, nodes, ready, resolvedTheme, sceneVersion]);

  // Selection focus: ease the camera toward the selected resource over the
  // contract's 700–1100 ms window. Position updates during a drag must not
  // re-trigger camera easing; reduced motion lands at the final pose.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !selectedKey || !ready) return;
    const selectedNode = nodesByKeyRef.current.get(selectedKey);
    if (!selectedNode) return;
    const host = hostRef.current;
    const current: CameraPose = {
      position: [engine.camera.position.x, engine.camera.position.y, engine.camera.position.z],
      target: [engine.controls.target.x, engine.controls.target.y, engine.controls.target.z]
    };
    const homeDistance = Math.hypot(
      engine.homePose.position[0] - engine.homePose.target[0],
      engine.homePose.position[1] - engine.homePose.target[1],
      engine.homePose.position[2] - engine.homePose.target[2]
    );
    engine.startTransition(
      computeFocusPose({
        node: selectedNode,
        current,
        compact: isCompactStage(host),
        homeDistance
      }),
      JOURNEY_CAMERA.transitionMs
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, ready, sceneVersion]);

  // Path focus: frame the researcher's participating nodes with surrounding
  // context visible. Clearing path focus is handled by the shell's Home
  // command so clearing focus never teleports or loses the overview.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready || !focusedPathId) return;
    const host = hostRef.current;
    const aspect = (host?.clientWidth || 1) / (host?.clientHeight || 1);
    const current: CameraPose = {
      position: [engine.camera.position.x, engine.camera.position.y, engine.camera.position.z],
      target: [engine.controls.target.x, engine.controls.target.y, engine.controls.target.z]
    };
    engine.startTransition(
      computePathFocusPose({
        nodes: environmentNodesRef.current,
        pathId: focusedPathId,
        current,
        home: engine.homePose,
        aspect,
        compact: isCompactStage(host)
      }),
      JOURNEY_CAMERA.transitionMs
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedPathId, ready, sceneVersion]);

  // Connected state: canonical neighbours of the selected resource receive a
  // restrained ivory ring so the selection reads as a woven relationship, not
  // as an isolated object.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    const { three: THREE, overlayRoot, environment } = engine;
    disposeGroup(THREE, overlayRoot);
    overlayRoot.clear();
    if (!selectedKey) return;
    const neighbourKeys = new Set<string>();
    for (const edge of edges) {
      if (edge.fromKey === selectedKey) neighbourKeys.add(edge.toKey);
      if (edge.toKey === selectedKey) neighbourKeys.add(edge.fromKey);
    }
    neighbourKeys.delete(selectedKey);
    const neighbours = [...neighbourKeys]
      .map((key) => nodes.find((node) => node.key === key))
      .filter((node): node is AtlasNode => Boolean(node))
      .slice(0, 64);
    if (neighbours.length === 0) return;
    const nodeTheme = journeyNodeTheme(resolvedTheme);
    const material = new THREE.MeshBasicMaterial({
      color: nodeTheme.selection.outer,
      transparent: true,
      opacity: 0.46,
      blending:
        nodeTheme.selection.blending === "additive"
          ? THREE.AdditiveBlending
          : THREE.NormalBlending,
      depthWrite: false,
      toneMapped: false
    });
    const rings = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1, 0.03, 5, 56),
      material,
      neighbours.length
    );
    const dummy = new THREE.Object3D();
    neighbours.forEach((node, index) => {
      const radius =
        (node.entityType === "TOPIC"
          ? 2.5
          : node.entityType === "REPORT"
            ? 2.55
            : node.entityType === "PAPER"
              ? 2.05
              : node.entityType === "FINDING"
                ? 2.25
                : 1.8) *
        NODE_SCALE *
        (node.shared ? 1.16 : 1.04);
      dummy.position.set(node.position.x, environment.floorY(node) + 0.26, node.position.z);
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.scale.setScalar(radius);
      dummy.updateMatrix();
      rings.setMatrixAt(index, dummy.matrix);
    });
    rings.instanceMatrix.needsUpdate = true;
    overlayRoot.add(rings);
    return () => {
      disposeGroup(THREE, overlayRoot);
      overlayRoot.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, nodes, ready, resolvedTheme, sceneVersion, selectedKey]);

  // Reset signal restores the establishing composition in one smooth move.
  useEffect(() => {
    if (resetSignal === 0) return;
    const engine = engineRef.current;
    if (!engine) return;
    engine.startTransition(engine.homePose, JOURNEY_CAMERA.transitionMs);
  }, [resetSignal]);

  // Explicit camera presets: overview (home), top-down, and a closer angled
  // view. Every preset uses the same eased transition and latest-command-wins
  // controller; reduced motion lands immediately.
  useEffect(() => {
    if (!cameraCommand) return;
    const engine = engineRef.current;
    if (!engine) return;
    const host = hostRef.current;
    engine.startTransition(
      computePresetPose({
        home: engine.homePose,
        mode: cameraCommand.mode,
        compact: isCompactStage(host)
      }),
      JOURNEY_CAMERA.transitionMs
    );
  }, [cameraCommand]);

  // Adaptive resolution without recreating the context.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const dpr = window.devicePixelRatio || 1;
    const limit =
      quality === "high"
        ? 2
        : quality === "low"
          ? engine.software
            ? 0.82
            : 1.15
          : engine.software
            ? 0.82
            : 1.5;
    engine.renderer.setPixelRatio(Math.min(dpr, limit));
    engine.renderer.shadowMap.enabled = engine.environment.shadows.enabled && quality !== "low";
  }, [quality]);

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-testid="journey-atlas-host"
      ref={hostRef}
    >
      {failed ? (
        <JourneyFallback
          ariaLabel={ariaLabel}
          edges={edges}
          fallback={fallback}
          fallbackHint={fallbackHint}
          fallbackTitle={fallbackTitle}
          focusedPathId={focusedPathId}
          nodes={nodes}
          onSelect={onSelect}
          regionLabels={regionLabels}
          selectedKey={selectedKey}
          statusLabels={statusLabels}
        />
      ) : null}

      {!failed ? (
        <>
          <button
            aria-label={dragHandleLabel}
            className="absolute z-20 inline-flex h-7 items-center gap-1 rounded-full border border-accent/50 bg-canvas/90 px-2.5 text-[10px] font-medium text-accent shadow-overlay backdrop-blur transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent"
            data-journey-drag-handle="true"
            data-testid="journey-node-drag-handle"
            ref={dragHandleRef}
            style={{ left: 0, top: 0, opacity: 0, pointerEvents: "none", touchAction: "none" }}
            title={dragHandleLabel}
            type="button"
          >
            <span aria-hidden="true">✥</span>
            <span className="hidden sm:inline">{dragHandleShortLabel}</span>
          </button>
          <div
            className="rf-journey-node-label pointer-events-none absolute z-10 max-w-[280px] rounded-md px-2.5 py-1.5 text-xs shadow-overlay"
            data-testid="journey-selected-label"
            ref={selectedLabelRef}
            style={{ left: 0, top: 0, opacity: 0 }}
          >
            <span className="block font-medium leading-snug text-ink">{selectedNode?.title}</span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-wide text-accent">
              <span>
                {selectedNode
                  ? (regionLabels[selectedNode.entityType] ?? selectedNode.entityType)
                  : null}
              </span>
              {selectedNode && statusLabels?.[selectedNode.status] ? (
                <>
                  <span aria-hidden="true" className="text-muted/70">
                    ·
                  </span>
                  <span className="normal-case tracking-normal text-ivory/85">
                    {statusLabels[selectedNode.status]}
                  </span>
                </>
              ) : null}
              {selectedNode?.shared ? (
                <>
                  <span aria-hidden="true" className="text-muted/70">
                    ·
                  </span>
                  <span className="normal-case tracking-normal text-ivory/75">
                    {selectedNode.participants.length}×
                  </span>
                </>
              ) : null}
            </span>
            {selectedNode && selectedNode.participants.length > 0 ? (
              <span aria-hidden="true" className="mt-1 flex items-center gap-1">
                {selectedNode.participants.slice(0, 6).map((participant) => (
                  <span
                    className="h-1 w-4 rounded-full"
                    key={participant.pathId}
                    style={pathThreadSwatchStyle(participant.colorKey)}
                  />
                ))}
              </span>
            ) : null}
          </div>
          <div
            className="rf-journey-node-label pointer-events-none absolute z-10 max-w-[240px] rounded-md px-2.5 py-1.5 text-xs shadow-overlay"
            data-testid="journey-hover-label"
            ref={hoveredLabelRef}
            style={{ left: 0, top: 0, opacity: 0 }}
          >
            <span className="block truncate text-ink">{hoveredNode?.title}</span>
            {hoveredNode ? (
              <span className="mt-0.5 block text-[10px] text-muted">
                {regionLabels[hoveredNode.entityType] ?? hoveredNode.entityType}
                {statusLabels?.[hoveredNode.status] ? ` · ${statusLabels[hoveredNode.status]}` : ""}
              </span>
            ) : null}
          </div>
        </>
      ) : null}

      {/* Keyboard and screen-reader alternative to pointer selection. */}
      <ul className="sr-only">
        {nodes.map((node) => (
          <li key={node.key}>
            <button
              data-entity-id={node.entityId}
              data-entity-type={node.entityType}
              data-node-key={node.key}
              onClick={() => onSelect(node.key)}
              type="button"
            >
              {regionLabels[node.entityType] ?? node.entityType}: {node.title}
              {statusLabels?.[node.status] ? ` — ${statusLabels[node.status]}` : ""}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function isCompactStage(host: HTMLElement | null): boolean {
  const width = host?.clientWidth ?? 0;
  return width < 480 || (typeof window !== "undefined" && window.innerWidth < 640);
}

function countVisibleNodes(
  THREE: typeof ThreeNS,
  camera: ThreeNS.PerspectiveCamera,
  width: number,
  height: number,
  nodes: Iterable<AtlasNode>
): number {
  if (width <= 0 || height <= 0) return 0;
  const projected = new THREE.Vector3();
  let visible = 0;
  for (const node of nodes) {
    projected.set(node.position.x, node.position.y + 0.4, node.position.z).project(camera);
    if (
      projected.z >= -1 &&
      projected.z <= 1 &&
      projected.x >= -1 &&
      projected.x <= 1 &&
      projected.y >= -1 &&
      projected.y <= 1
    ) {
      visible += 1;
    }
  }
  return visible;
}

function portGeometry(THREE: typeof ThreeNS, pattern: number): ThreeNS.BufferGeometry {
  switch (pattern) {
    case 0:
      return new THREE.OctahedronGeometry(0.3, 0);
    case 1:
      return new THREE.TetrahedronGeometry(0.34, 0);
    case 2:
      return new THREE.BoxGeometry(0.42, 0.42, 0.42);
    case 3:
      return new THREE.ConeGeometry(0.3, 0.58, 4);
    case 4:
      return new THREE.DodecahedronGeometry(0.3, 0);
    case 5:
      return new THREE.CylinderGeometry(0.27, 0.27, 0.22, 8);
    case 6:
      return new THREE.SphereGeometry(0.27, 10, 8);
    default:
      return new THREE.TorusGeometry(0.25, 0.11, 6, 16);
  }
}

function portShapeScale(pattern: number): number {
  switch (pattern) {
    case 2:
      return 0.88;
    case 5:
      return 1.12;
    case 7:
      return 1.05;
    default:
      return 1;
  }
}

function directionExposure(_direction: ArtDirection): number {
  return 1.06;
}

function probeSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") || canvas.getContext("webgl")) as
      | WebGLRenderingContext
      | null;
    if (!gl) return false;
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    const name = extension
      ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) ?? "")
      : String(gl.getParameter(gl.RENDERER) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen/i.test(name);
  } catch {
    return false;
  }
}

function detectSoftwareRenderer(renderer: ThreeNS.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    const name = extension
      ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) ?? "")
      : String(gl.getParameter(gl.RENDERER) ?? "");
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen/i.test(name);
  } catch {
    return false;
  }
}

function edgeSamples(
  THREE: typeof ThreeNS,
  from: ThreeNS.Vector3,
  to: ThreeNS.Vector3,
  segments: number
): ThreeNS.Vector3[] {
  const distance = from.distanceTo(to);
  const control = from
    .clone()
    .add(to)
    .multiplyScalar(0.5)
    .add(new THREE.Vector3(0, 0.45 + distance * 0.045, 0));
  const curve = new THREE.QuadraticBezierCurve3(from, control, to);
  return curve.getPoints(segments);
}

const NODE_SCALE = 1.24;

const STATUS_ACCENT: Record<JourneyNodeStatusValue, string> = {
  ACTIVE: "#73e2d6",
  PLANNED: "#89a9e8",
  BLOCKED: "#ef8ea0",
  COMPLETED: "#e3c383",
  ABANDONED: "#738096"
};

const GEM_SPEC: Record<
  JourneyEntityTypeValue,
  { lift: number; scale: number }
> = {
  TOPIC: { lift: 1.02, scale: 1.42 },
  PAPER: { lift: 0.82, scale: 0.62 },
  FINDING: { lift: 0.62, scale: 0.94 },
  REPORT: { lift: 0.88, scale: 1.04 },
  TASK: { lift: 0.46, scale: 0.56 },
  WEBSITE: { lift: 0.72, scale: 0.82 }
};

function sharedPortAngle(node: AtlasNode, pathId: string): number {
  const participants = node.participants;
  const index = Math.max(
    0,
    participants.findIndex((participant) => participant.pathId === pathId)
  );
  return (
    ((hashString(node.key) % 628) / 100) +
    (index / Math.max(participants.length, 1)) * Math.PI * 2
  );
}

/**
 * Deliberate thread attachment. A shared resource has one fixed port per
 * researcher path; a single-owner resource meets its thread on the side facing
 * the next canonical node. No edge ever merges threads at the resource centre.
 */
function nodePortPosition(
  THREE: typeof ThreeNS,
  node: AtlasNode,
  pathId: string,
  other: { x: number; z: number }
): ThreeNS.Vector3 {
  if (node.shared) {
    const angle = sharedPortAngle(node, pathId);
    const radius = 2.92 * NODE_SCALE;
    return new THREE.Vector3(
      node.position.x + Math.cos(angle) * radius,
      node.position.y + 0.04,
      node.position.z + Math.sin(angle) * radius
    );
  }
  const dx = other.x - node.position.x;
  const dz = other.z - node.position.z;
  const length = Math.hypot(dx, dz) || 1;
  const radius =
    (node.entityType === "TOPIC"
      ? 1.95
      : node.entityType === "REPORT"
        ? 1.95
        : node.entityType === "PAPER"
          ? 1.52
          : node.entityType === "FINDING"
            ? 1.72
            : 1.28) * NODE_SCALE;
  return new THREE.Vector3(
    node.position.x + (dx / length) * radius,
    node.position.y + 0.06,
    node.position.z + (dz / length) * radius
  );
}

function extrudeFlat(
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

function starShape2(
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

function polygonShape2(
  THREE: typeof ThreeNS,
  sides: number,
  radius: number,
  rotation = 0
): ThreeNS.Shape {
  const shape = new THREE.Shape();
  for (let index = 0; index < sides; index += 1) {
    const angle = rotation + (index / sides) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function ringShape2(
  THREE: typeof ThreeNS,
  sides: number,
  outer: number,
  inner: number,
  rotation = 0
): ThreeNS.Shape {
  const shape = polygonShape2(THREE, sides, outer, rotation);
  const hole = new THREE.Path();
  for (let index = 0; index < sides; index += 1) {
    const angle = rotation + (index / sides) * Math.PI * 2;
    const x = Math.cos(angle) * inner;
    const y = Math.sin(angle) * inner;
    if (index === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

function flowerShape2(
  THREE: typeof ThreeNS,
  petals: number,
  outer: number,
  inner: number
): ThreeNS.Shape {
  const shape = new THREE.Shape();
  const samples = 192;
  for (let index = 0; index <= samples; index += 1) {
    const theta = (index / samples) * Math.PI * 2;
    const wave = Math.pow(Math.abs(Math.cos((petals * theta) / 2)), 0.72);
    const radius = inner + (outer - inner) * wave;
    const x = Math.cos(theta) * radius;
    const y = Math.sin(theta) * radius;
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function petalGeometryShape2(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.4);
  shape.bezierCurveTo(1.1, -0.7, 1.15, 0.8, 0, 1.6);
  shape.bezierCurveTo(-1.15, 0.8, -1.1, -0.7, 0, -1.4);
  shape.closePath();
  return shape;
}

function checkShape2(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(-0.78, 0.04);
  shape.lineTo(-0.5, -0.32);
  shape.lineTo(-0.16, 0.0);
  shape.lineTo(0.44, -0.66);
  shape.lineTo(0.74, -0.38);
  shape.lineTo(-0.16, 0.54);
  shape.lineTo(-0.5, 0.32);
  shape.closePath();
  return shape;
}

function plusShape2(THREE: typeof ThreeNS): ThreeNS.Shape {
  const shape = new THREE.Shape();
  const arm = 0.58;
  const width = 0.18;
  const points: Array<[number, number]> = [
    [-width, -arm],
    [width, -arm],
    [width, -width],
    [arm, -width],
    [arm, width],
    [width, width],
    [width, arm],
    [-width, arm],
    [-width, width],
    [-arm, width],
    [-arm, -width],
    [-width, -width]
  ];
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  return shape;
}

function makePageGeometry(THREE: typeof ThreeNS): ThreeNS.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([
    // left leaf
    -1.38, 0.94, -0.1,
    0, 1.08, 0.08,
    0, -0.9, 0.08,
    -1.38, -0.76, -0.1,
    // right leaf
    0, 1.08, 0.08,
    1.38, 0.94, -0.1,
    1.38, -0.76, -0.1,
    0, -0.9, 0.08
  ]);
  const uvs = new Float32Array([
    0, 1, 0.5, 1, 0.5, 0, 0, 0,
    0.5, 1, 1, 1, 1, 0, 0.5, 0
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  geometry.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makePageTexture(THREE: typeof ThreeNS): ThreeNS.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ece2c8";
    context.fillRect(0, 0, 512, 256);
    const gradient = context.createLinearGradient(0, 0, 512, 256);
    gradient.addColorStop(0, "rgba(255,250,235,0.35)");
    gradient.addColorStop(1, "rgba(96,82,56,0.16)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 256);

    // Fine illuminated border and gold rule.
    context.strokeStyle = "#b99a5b";
    context.lineWidth = 3;
    context.strokeRect(14, 14, 484, 228);
    context.strokeStyle = "rgba(185,154,91,0.55)";
    context.lineWidth = 1;
    context.strokeRect(21, 21, 470, 214);
    // Center crease.
    context.strokeStyle = "rgba(38,52,74,0.35)";
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(256, 18);
    context.lineTo(256, 238);
    context.stroke();

    // Delicate structural text-like markings (not fake readable content).
    context.strokeStyle = "#29416a";
    for (let side = 0; side < 2; side += 1) {
      const left = side === 0 ? 36 : 278;
      context.fillStyle = side === 0 ? "#9b3b52" : "#b08c4e";
      context.fillRect(left, 36, 42, 5);
      for (let line = 0; line < 9; line += 1) {
        const y = 58 + line * 15;
        const width = 168 - ((line * 37 + side * 23) % 46);
        context.globalAlpha = line === 8 ? 0.45 : 0.78;
        context.lineWidth = 2.2;
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(left + width, y);
        context.stroke();
      }
    }
    context.globalAlpha = 1;
    // Folded-corner hint on the right leaf.
    context.fillStyle = "rgba(185,154,91,0.3)";
    context.beginPath();
    context.moveTo(482, 28);
    context.lineTo(482, 68);
    context.lineTo(442, 28);
    context.closePath();
    context.fill();
    context.strokeStyle = "#b99a5b";
    context.lineWidth = 1.5;
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function smoothstepRange(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function blendChanged(next: number, previous: number): boolean {
  if (previous < 0) return true;
  if (next === 0 && previous !== 0) return true;
  if (next === 1 && previous !== 1) return true;
  return Math.abs(next - previous) > 0.02;
}

/**
 * Smooth distance-based LOD. Groups own dedicated materials so their opacity
 * can fade without affecting the shared relief/node materials elsewhere.
 */
function setGroupBlend(group: ThreeNS.Object3D, blend: number): void {
  const visible = blend > 0.015;
  group.visible = visible;
  if (!visible) return;
  group.traverse((object) => {
    const mesh = object as ThreeNS.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const target = material as ThreeNS.Material & {
        userData: { rfBaseOpacity?: number; rfBlend?: number };
      };
      if (target.userData.rfBaseOpacity === undefined) {
        target.userData.rfBaseOpacity = target.opacity;
      }
      if (target.userData.rfBlend !== blend) {
        target.transparent = true;
        target.opacity = (target.userData.rfBaseOpacity as number) * blend;
        target.userData.rfBlend = blend;
      }
    }
  });
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function makeGlowTexture(THREE: typeof ThreeNS): ThreeNS.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.16, "rgba(255,255,255,0.7)");
    gradient.addColorStop(0.42, "rgba(255,255,255,0.22)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function disposeGroup(THREE: typeof ThreeNS, group: ThreeNS.Object3D): void {
  group.traverse((object) => {
    const mesh = object as ThreeNS.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      for (const item of material) disposeMaterial(item);
    } else if (material) {
      disposeMaterial(material);
    }
  });
}

function disposeObject(THREE: typeof ThreeNS, object: ThreeNS.Object3D): void {
  const mesh = object as ThreeNS.Mesh & { material?: ThreeNS.Material | ThreeNS.Material[] };
  if (mesh.geometry) mesh.geometry.dispose();
  if (Array.isArray(mesh.material)) {
    for (const material of mesh.material) disposeMaterial(material);
  } else if (mesh.material) {
    disposeMaterial(mesh.material);
  }
}

const TEXTURE_SLOTS = [
  "map",
  "bumpMap",
  "normalMap",
  "roughnessMap",
  "alphaMap",
  "emissiveMap",
  "lightMap",
  "aoMap"
] as const;

function disposeMaterial(material: ThreeNS.Material): void {
  const candidate = material as ThreeNS.Material & Record<string, unknown>;
  for (const slot of TEXTURE_SLOTS) {
    const texture = candidate[slot] as ThreeNS.Texture | null | undefined;
    if (texture && typeof texture.dispose === "function" && !texture.userData.shared) {
      texture.dispose();
    }
  }
  material.dispose();
}

export type { ArtDirection };
