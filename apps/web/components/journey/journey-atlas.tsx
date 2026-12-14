"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type * as ThreeNS from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import type { AtlasEdge, AtlasNode } from "@/components/journey/journey-model";
import type { JourneyEntityTypeValue } from "@paper-viewer/core/journey";
import {
  buildEnvironment,
  type ArtDirection,
  type EffectiveQuality,
  type UniverseEnvironment
} from "@/components/journey/journey-universe";

type Quality = "auto" | "high" | "low";

type SelectionVisuals = {
  ring: ThreeNS.Mesh;
  outerRing: ThreeNS.Mesh;
  beam: ThreeNS.Mesh;
  glyph: ThreeNS.Mesh;
  halo: ThreeNS.Sprite;
  hover: ThreeNS.Mesh;
};

type Engine = {
  three: typeof ThreeNS;
  scene: ThreeNS.Scene;
  camera: ThreeNS.PerspectiveCamera;
  renderer: ThreeNS.WebGLRenderer;
  controls: OrbitControlsImpl;
  dataRoot: ThreeNS.Group;
  environment: UniverseEnvironment;
  selection: SelectionVisuals;
  glowTexture: ThreeNS.Texture;
  focusTarget: ThreeNS.Vector3 | null;
  focusCamera: ThreeNS.Vector3 | null;
  focusUntil: number;
  lastInteraction: number;
  homeCamera: ThreeNS.Vector3;
  active: boolean;
  visible: boolean;
  software: boolean;
};

type EdgeUniforms = {
  uTime: { value: number };
  uMotion: { value: number };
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
  regionLabels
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
  const edgeUniformsRef = useRef<EdgeUniforms | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const selectedLabelRef = useRef<HTMLDivElement>(null);
  const hoveredLabelRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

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
          antialias: true,
          powerPreference: "high-performance"
        });
        renderer.setClearColor(0x05080f, 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = directionExposure(artDirection) * 1.16;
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
          760
        );
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.rotateSpeed = 0.52;
        controls.zoomSpeed = 0.82;
        controls.panSpeed = 0.6;
        controls.minDistance = 24;
        controls.maxDistance = 280;
        controls.minPolarAngle = Math.PI * 0.06;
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
          environmentNodesRef.current
        );
        scene.add(environment.group);
        scene.fog = new THREE.FogExp2(environment.fogColor, environment.fogDensity);

        const homeTarget = new THREE.Vector3(...environment.camera.target);
        const homeCamera = new THREE.Vector3(...environment.camera.position);
        const hostAspect = (host.clientWidth || 1) / (host.clientHeight || 1);
        if (hostAspect < 1.3) {
          const fit = Math.min(1.9, 1.3 / hostAspect);
          homeCamera.sub(homeTarget).multiplyScalar(fit).add(homeTarget);
        }
        camera.position.copy(homeCamera);
        controls.target.copy(homeTarget);
        controls.update();

        renderer.shadowMap.enabled = environment.shadows.enabled;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setPixelRatio(
          Math.min(
            window.devicePixelRatio || 1,
            effective === "high" ? 2 : effective === "balanced" ? 1.5 : 1.15
          )
        );

        const dataRoot = new THREE.Group();
        scene.add(dataRoot);

        const selectionRingMaterial = new THREE.MeshBasicMaterial({
          color: 0x5eead4,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false
        });
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(1.62, 0.035, 8, 72),
          selectionRingMaterial
        );
        ring.rotation.x = Math.PI / 2;
        ring.visible = false;
        scene.add(ring);

        const outerRing = new THREE.Mesh(
          new THREE.TorusGeometry(2.05, 0.014, 6, 84),
          new THREE.MeshBasicMaterial({
            color: 0xf6f0e2,
            transparent: true,
            opacity: 0.55,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        outerRing.rotation.x = Math.PI / 2;
        outerRing.visible = false;
        scene.add(outerRing);

        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 1, 8, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x5eead4,
            transparent: true,
            opacity: 0.42,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false
          })
        );
        beam.visible = false;
        scene.add(beam);

        const glyph = new THREE.Mesh(
          new THREE.PlaneGeometry(7.2, 7.2),
          new THREE.MeshBasicMaterial({
            map: glowTexture,
            color: 0x2dd4bf,
            transparent: true,
            opacity: 0.35,
            blending: THREE.AdditiveBlending,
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
            color: 0x5eead4,
            transparent: true,
            opacity: 0.55,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false
          })
        );
        halo.scale.set(5.6, 5.6, 1);
        halo.visible = false;
        scene.add(halo);

        const hover = new THREE.Mesh(
          new THREE.TorusGeometry(1.28, 0.02, 6, 56),
          new THREE.MeshBasicMaterial({
            color: 0xd9cba8,
            transparent: true,
            opacity: 0.6,
            blending: THREE.AdditiveBlending,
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
          environment,
          selection: { ring, outerRing, beam, glyph, halo, hover },
          glowTexture,
          focusTarget: null,
          focusCamera: null,
          focusUntil: 0,
          lastInteraction: performance.now(),
          homeCamera,
          active: true,
          visible: true,
          software
        };
        engineRef.current = engine;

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
        const pick = (event: PointerEvent): string | null => {
          const mesh = nodeMeshRef.current;
          if (!mesh) return null;
          pointerToNdc(event);
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObject(mesh, false);
          const hit = hits.find((item) => typeof item.instanceId === "number");
          if (!hit || hit.instanceId === undefined) return null;
          return nodeKeysRef.current[hit.instanceId] ?? null;
        };
        const onPointerDown = (event: PointerEvent) => {
          downX = event.clientX;
          downY = event.clientY;
          engine.lastInteraction = performance.now();
        };
        const onPointerUp = (event: PointerEvent) => {
          if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;
          const key = pick(event);
          onSelectRef.current(key);
        };
        const onPointerMove = (event: PointerEvent) => {
          const now = performance.now();
          if (now - lastHoverCheck < 45) return;
          lastHoverCheck = now;
          const key = pick(event);
          renderer.domElement.style.cursor = key ? "pointer" : "grab";
          setHoveredKey((current) => (current === key ? current : key));
        };
        const onPointerLeave = () => {
          setHoveredKey(null);
          renderer.domElement.style.cursor = "grab";
        };
        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.addEventListener("pointermove", onPointerMove);
        renderer.domElement.addEventListener("pointerleave", onPointerLeave);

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
          engine.focusTarget = null;
          engine.focusCamera = null;
          engine.focusUntil = 0;
          engine.lastInteraction = performance.now();
        });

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
          projected.set(node.position.x, node.position.y + 3.6, node.position.z);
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

        const frame = () => {
          raf = requestAnimationFrame(frame);
          if (!engine.active || !engine.visible) return;
          const delta = clock.getDelta();
          const time = clock.elapsedTime;
          const motion = !reducedMotionRef.current;
          controls.update();

          if (engine.focusTarget && engine.focusCamera) {
            if (performance.now() < engine.focusUntil) {
              controls.target.lerp(engine.focusTarget, 0.085);
              camera.position.lerp(engine.focusCamera, 0.085);
            } else {
              engine.focusTarget = null;
              engine.focusCamera = null;
            }
          }

          if (motion) {
            for (const animate of environment.animations) animate(time, delta);
          }
          if (edgeUniformsRef.current) {
            edgeUniformsRef.current.uTime.value = time;
            edgeUniformsRef.current.uMotion.value = motion ? 1 : 0;
          }

          const selected = selectedRef.current
            ? nodesByKeyRef.current.get(selectedRef.current)
            : null;
          if (selected) {
            const selectedFloor = environment.floorY(selected);
            const sharedScale = selected.shared ? 1.18 : 1;
            ring.visible = true;
            ring.position.set(selected.position.x, selected.position.y + 0.05, selected.position.z);
            const pulse = motion ? 1 + Math.sin(time * 2.1) * 0.045 : 1;
            ring.scale.setScalar(pulse * sharedScale);
            (ring.material as ThreeNS.MeshBasicMaterial).opacity =
              motion ? 0.68 + Math.sin(time * 2.1) * 0.2 : 0.82;

            outerRing.visible = true;
            outerRing.position.set(
              selected.position.x,
              selected.position.y + 0.06,
              selected.position.z
            );
            outerRing.rotation.z = motion ? time * 0.18 : 0;
            outerRing.scale.setScalar(sharedScale);

            const beamHeight = Math.max(1.2, selected.position.y - selectedFloor + 1.4);
            beam.visible = true;
            beam.scale.set(1, beamHeight, 1);
            beam.position.set(
              selected.position.x,
              selectedFloor + beamHeight / 2,
              selected.position.z
            );

            glyph.visible = true;
            glyph.position.set(selected.position.x, selectedFloor + 0.035, selected.position.z);
            glyph.scale.setScalar(selected.shared ? 1.35 : 1);
            (glyph.material as ThreeNS.MeshBasicMaterial).opacity = motion
              ? 0.28 + Math.sin(time * 1.7) * 0.08
              : 0.32;

            halo.visible = true;
            halo.position.set(selected.position.x, selected.position.y, selected.position.z);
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
            hover.position.set(hovered.position.x, hovered.position.y + 0.04, hovered.position.z);
          } else {
            hover.visible = false;
          }

          positionLabel(selectedLabelRef.current, selectedRef.current);
          positionLabel(hoveredLabelRef.current, hoveredRef.current);

          renderer.render(scene, camera);
          void tmpColor;
        };
        frame();
        setReady(true);

        cleanup = () => {
          cancelAnimationFrame(raf);
          observer.disconnect();
          intersectionObserver.disconnect();
          document.removeEventListener("visibilitychange", onVisibility);
          renderer.domElement.removeEventListener("pointerdown", onPointerDown);
          renderer.domElement.removeEventListener("pointerup", onPointerUp);
          renderer.domElement.removeEventListener("pointermove", onPointerMove);
          renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
          controls.dispose();
          disposeGroup(THREE, environment.group);
          disposeGroup(THREE, dataRoot);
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
          nodeMeshRef.current = null;
          setReady(false);
        };
      } catch {
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cleanup();
    };
    // The camera/scene is intentionally rebuilt when the art direction changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artDirection, quality]);

  // Data lifecycle: nodes and canonical path ribbons are rebuilt when the
  // filtered dataset changes, independently of selection and camera.
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    const { three: THREE, dataRoot, environment } = engine;
    disposeGroup(THREE, dataRoot);
    dataRoot.clear();
    edgeUniformsRef.current = null;

    const crystalGeometry = new THREE.OctahedronGeometry(1.62, 0);
    const crystalMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0.36,
      emissive: new THREE.Color(0x0b2030),
      emissiveIntensity: 0.85
    });
    const crystals = new THREE.InstancedMesh(
      crystalGeometry,
      crystalMaterial,
      Math.max(nodes.length, 1)
    );
    crystals.count = nodes.length;
    crystals.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const pedestalGeometry = new THREE.CylinderGeometry(0.11, 0.48, 1, 6);
    const pedestalMaterial = new THREE.MeshStandardMaterial({
      color: 0x7a5c33,
      roughness: 0.36,
      metalness: 0.88
    });
    const pedestalPlacements: Array<{ node: AtlasNode; floor: number; height: number }> = [];
    for (const node of nodes) {
      const floor = environment.floorY(node);
      const height = Math.max(0.2, node.position.y - 0.68 - floor);
      pedestalPlacements.push({ node, floor, height });
    }
    const pedestals = new THREE.InstancedMesh(
      pedestalGeometry,
      pedestalMaterial,
      Math.max(pedestalPlacements.length, 1)
    );
    pedestals.count = pedestalPlacements.length;
    pedestals.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    pedestals.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const ivory = new THREE.Color(0xf6f0e2);
    const glowSizes = new Float32Array(nodes.length);
    const glowColors = new Float32Array(nodes.length * 3);

    nodes.forEach((node, index) => {
      dummy.position.set(node.position.x, node.position.y, node.position.z);
      dummy.scale.setScalar(node.shared ? 1.34 : 1);
      dummy.rotation.set(0.38, index * 0.62, 0.12);
      dummy.updateMatrix();
      crystals.setMatrixAt(index, dummy.matrix);
      color.set(node.participants[0]?.color ?? "#94a3b8");
      if (node.shared) color.lerp(ivory, 0.32);
      crystals.setColorAt(index, color);
      glowSizes[index] = node.shared ? 15.0 : 10.4;
      glowColors[index * 3] = color.r;
      glowColors[index * 3 + 1] = color.g;
      glowColors[index * 3 + 2] = color.b;
    });

    pedestalPlacements.forEach((placement, index) => {
      dummy.position.set(
        placement.node.position.x,
        placement.floor + placement.height / 2,
        placement.node.position.z
      );
      dummy.scale.set(1, placement.height, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      pedestals.setMatrixAt(index, dummy.matrix);
    });

    // Every resource stands on a small masonry plinth and a turquoise rune ring.
    const plinthGeometry = new THREE.CylinderGeometry(0.78, 1.02, 0.16, 8);
    const plinthMaterial = new THREE.MeshStandardMaterial({
      color: 0xcdbb93,
      roughness: 0.5,
      metalness: 0.32,
      emissive: 0x1a1408,
      emissiveIntensity: 0.45
    });
    const plinths = new THREE.InstancedMesh(
      plinthGeometry,
      plinthMaterial,
      Math.max(pedestalPlacements.length, 1)
    );
    plinths.count = pedestalPlacements.length;
    plinths.receiveShadow = true;
    const runeGeometry = new THREE.TorusGeometry(1.16, 0.032, 6, 48);
    const runeMaterial = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    });
    const runes = new THREE.InstancedMesh(
      runeGeometry,
      runeMaterial,
      Math.max(pedestalPlacements.length, 1)
    );
    runes.count = pedestalPlacements.length;
    pedestalPlacements.forEach((placement, index) => {
      dummy.position.set(
        placement.node.position.x,
        placement.floor + 0.09,
        placement.node.position.z
      );
      dummy.scale.set(1, 1, 1);
      dummy.rotation.set(0, index * 0.37, 0);
      dummy.updateMatrix();
      plinths.setMatrixAt(index, dummy.matrix);
      dummy.position.set(
        placement.node.position.x,
        placement.floor + 0.2,
        placement.node.position.z
      );
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      runes.setMatrixAt(index, dummy.matrix);
    });
    plinths.instanceMatrix.needsUpdate = true;
    runes.instanceMatrix.needsUpdate = true;

    crystals.instanceMatrix.needsUpdate = true;
    if (crystals.instanceColor) crystals.instanceColor.needsUpdate = true;
    crystals.userData.nodeKeys = nodes.map((node) => node.key);
    nodeMeshRef.current = crystals;
    nodeKeysRef.current = nodes.map((node) => node.key);
    dataRoot.add(crystals, pedestals, plinths, runes);

    // Shared resources carry an ivory double ring; colour stays a researcher
    // signal, so this ring is deliberately achromatic.
    const sharedNodes = nodes.filter((node) => node.shared);
    if (sharedNodes.length > 0) {
      const sharedGeometry = new THREE.TorusGeometry(1.32, 0.034, 6, 56);
      const sharedMaterial = new THREE.MeshStandardMaterial({
        color: 0xf6f0e2,
        emissive: 0x6b5d3f,
        emissiveIntensity: 0.4,
        roughness: 0.4,
        metalness: 0.5
      });
      const sharedRings = new THREE.InstancedMesh(
        sharedGeometry,
        sharedMaterial,
        sharedNodes.length * 2
      );
      sharedNodes.forEach((node, index) => {
        for (let ringIndex = 0; ringIndex < 2; ringIndex += 1) {
          dummy.position.set(
            node.position.x,
            node.position.y + ringIndex * 0.28,
            node.position.z
          );
          dummy.rotation.set(Math.PI / 2, ringIndex * 0.7, 0);
          dummy.scale.setScalar(1 + ringIndex * 0.18);
          dummy.updateMatrix();
          sharedRings.setMatrixAt(index * 2 + ringIndex, dummy.matrix);
        }
      });
      sharedRings.instanceMatrix.needsUpdate = true;
      dataRoot.add(sharedRings);
    }

    // Soft discovery aura around every resource, one additive points draw.
    if (nodes.length > 0) {
      const glowGeometry = new THREE.BufferGeometry();
      const positions = new Float32Array(nodes.length * 3);
      nodes.forEach((node, index) => {
        positions[index * 3] = node.position.x;
        positions[index * 3 + 1] = node.position.y;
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
            gl_PointSize = clamp(aSize * (260.0 / max(18.0, -view.z)), 3.0, 44.0);
            gl_Position = projectionMatrix * view;
          }
        `,
        fragmentShader: `
          uniform sampler2D uMap;
          varying vec3 vColor;
          void main() {
            vec4 sprite = texture2D(uMap, gl_PointCoord);
            gl_FragColor = vec4(vColor * sprite.rgb, sprite.a * 0.62);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      dataRoot.add(new THREE.Points(glowGeometry, glowMaterial));
    }

    // Luminous research path ribbons with real flow along each canonical edge.
    if (edges.length > 0) {
      const positions: number[] = [];
      const underPositions: number[] = [];
      const colors: number[] = [];
      const alongs: number[] = [];
      const sides: number[] = [];
      const seeds: number[] = [];
      const indices: number[] = [];

      for (const edge of edges) {
        const samples = edgeSamples(THREE, edge, 26);
        const distances: number[] = [0];
        for (let index = 1; index < samples.length; index += 1) {
          distances.push(distances[index - 1]! + samples[index]!.distanceTo(samples[index - 1]!));
        }
        const total = Math.max(distances[distances.length - 1]!, 0.001);
        const seed = hashString(edge.id) % 1000 / 1000;
        const halfWidth = edge.fromIndex === 0 && edge.toIndex === 1 ? 0.46 : 0.36;
        color.set(edge.color);
        const startVertex = positions.length / 3;
        samples.forEach((sample, index) => {
          const previous = samples[Math.max(0, index - 1)]!;
          const next = samples[Math.min(samples.length - 1, index + 1)]!;
          const tangent = next.clone().sub(previous);
          if (tangent.lengthSq() < 0.0001) tangent.set(0, 0, 1);
          tangent.normalize();
          const side = tangent.clone().cross(new THREE.Vector3(0, 1, 0));
          if (side.lengthSq() < 0.0001) side.set(1, 0, 0);
          side.normalize().multiplyScalar(halfWidth);
          const along = distances[index]! / total;
          const underSide = side.clone().multiplyScalar(2.35);
          for (const direction of [-1, 1]) {
            positions.push(sample.x + side.x * direction, sample.y + side.y * direction, sample.z + side.z * direction);
            underPositions.push(
              sample.x + underSide.x * direction,
              sample.y + underSide.y * direction - 0.02,
              sample.z + underSide.z * direction
            );
            colors.push(color.r, color.g, color.b);
            alongs.push(along);
            sides.push(direction);
            seeds.push(seed);
          }
          if (index < samples.length - 1) {
            const offset = startVertex + index * 2;
            indices.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
          }
        });
      }

      const underGeometry = new THREE.BufferGeometry();
      underGeometry.setAttribute("position", new THREE.Float32BufferAttribute(underPositions, 3));
      underGeometry.setIndex(indices);
      underGeometry.computeBoundingSphere();

      const ribbonGeometry = new THREE.BufferGeometry();
      ribbonGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      ribbonGeometry.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
      ribbonGeometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(alongs, 1));
      ribbonGeometry.setAttribute("aSide", new THREE.Float32BufferAttribute(sides, 1));
      ribbonGeometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));
      ribbonGeometry.setIndex(indices);
      ribbonGeometry.computeBoundingSphere();

      const uniforms: EdgeUniforms = {
        uTime: { value: 0 },
        uMotion: { value: reducedMotionRef.current ? 0 : 1 }
      };
      const ribbonMaterial = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: `
          attribute vec3 aColor;
          attribute float aAlong;
          attribute float aSide;
          attribute float aSeed;
          varying vec3 vColor;
          varying float vAlong;
          varying float vSide;
          varying float vSeed;
          void main() {
            vColor = aColor;
            vAlong = aAlong;
            vSide = aSide;
            vSeed = aSeed;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uMotion;
          varying vec3 vColor;
          varying float vAlong;
          varying float vSide;
          varying float vSeed;
          void main() {
            float edge = smoothstep(1.0, 0.08, abs(vSide));
            float wave = sin((vAlong * 5.5 - uTime * 0.22 + vSeed * 6.2831) * 6.2831);
            float pulse = smoothstep(0.82, 1.0, wave) * uMotion;
            vec3 color = vColor * (0.44 + 0.85 * pulse);
            float alpha = (0.17 + 0.4 * edge + 0.66 * pulse * edge);
            gl_FragColor = vec4(color, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const underlay = new THREE.Mesh(
        underGeometry,
        new THREE.MeshBasicMaterial({
          color: 0x02060c,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      );
      underlay.renderOrder = 1;
      underlay.frustumCulled = false;
      const ribbon = new THREE.Mesh(ribbonGeometry, ribbonMaterial);
      ribbon.renderOrder = 2;
      ribbon.frustumCulled = false;
      dataRoot.add(underlay, ribbon);
      edgeUniformsRef.current = uniforms;
    }

    engine.focusTarget = null;
    engine.focusCamera = null;
    engine.focusUntil = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, nodes, ready]);

  // Selection focus: ease the camera toward the selected resource.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !selectedNode) return;
    const { three: THREE, camera, controls } = engine;
    const focus = new THREE.Vector3(
      selectedNode.position.x,
      selectedNode.position.y,
      selectedNode.position.z
    );
    const offset = new THREE.Vector3(0, 38, 42);
    engine.focusTarget = focus;
    engine.focusCamera = focus.clone().add(offset);
    engine.focusUntil = performance.now() + 1200;
    controls.target.copy(focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNode, ready]);

  // Reset signal restores the composition's authored camera.
  useEffect(() => {
    if (resetSignal === 0) return;
    const engine = engineRef.current;
    if (!engine) return;
    const { three: THREE, camera, controls, environment } = engine;
    engine.focusTarget = new THREE.Vector3(...environment.camera.target);
    engine.focusCamera = engine.homeCamera.clone();
    engine.focusUntil = performance.now() + 900;
    controls.target.copy(engine.focusTarget);
    camera.position.copy(engine.focusCamera);
  }, [resetSignal]);

  // Adaptive resolution without recreating the context.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const dpr = window.devicePixelRatio || 1;
    const limit =
      quality === "high" ? 2 : quality === "low" ? 1.15 : engine.software ? 1.15 : 1.5;
    engine.renderer.setPixelRatio(Math.min(dpr, limit));
    engine.renderer.shadowMap.enabled = engine.environment.shadows.enabled && quality !== "low";
  }, [quality]);

  return (
    <div className="relative h-full w-full overflow-hidden" ref={hostRef}>
      {failed ? (
        <div className="flex h-full min-h-[420px] items-center justify-center px-6">
          <p className="max-w-md text-center text-sm leading-relaxed text-muted">{fallback}</p>
        </div>
      ) : null}

      {!failed ? (
        <>
          <div
            className="pointer-events-none absolute z-10 max-w-[260px] rounded-md border border-accent/35 bg-canvas/88 px-2.5 py-1.5 text-xs shadow-overlay backdrop-blur"
            ref={selectedLabelRef}
            style={{ left: 0, top: 0, opacity: 0 }}
          >
            <span className="block truncate font-medium text-ink">{selectedNode?.title}</span>
            <span className="mt-0.5 block text-[10px] uppercase tracking-wide text-accent">
              {selectedNode
                ? (regionLabels[selectedNode.entityType] ?? selectedNode.entityType)
                : null}
            </span>
          </div>
          <div
            className="pointer-events-none absolute z-10 max-w-[220px] rounded-md border border-border/80 bg-canvas/80 px-2.5 py-1.5 text-xs shadow-overlay backdrop-blur"
            ref={hoveredLabelRef}
            style={{ left: 0, top: 0, opacity: 0 }}
          >
            <span className="block truncate text-ink">{hoveredNode?.title}</span>
          </div>
        </>
      ) : null}

      {/* Keyboard and screen-reader alternative to pointer selection. */}
      <ul className="sr-only">
        {nodes.map((node) => (
          <li key={node.key}>
            <button onClick={() => onSelect(node.key)} type="button">
              {node.entityType}: {node.title}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function directionExposure(_direction: ArtDirection): number {
  return 1.06;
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
  edge: AtlasEdge,
  segments: number
): ThreeNS.Vector3[] {
  const from = new THREE.Vector3(
    edge.fromPosition.x,
    edge.fromPosition.y + 0.18,
    edge.fromPosition.z
  );
  const to = new THREE.Vector3(
    edge.toPosition.x,
    edge.toPosition.y + 0.18,
    edge.toPosition.z
  );
  const distance = from.distanceTo(to);
  const control = from
    .clone()
    .add(to)
    .multiplyScalar(0.5)
    .add(new THREE.Vector3(0, 0.45 + distance * 0.018, 0));
  const curve = new THREE.QuadraticBezierCurve3(from, control, to);
  return curve.getPoints(segments);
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
