"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type * as ThreeNS from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import type { AtlasEdge, AtlasNode } from "@/components/journey/journey-model";
import type { JourneyEntityTypeValue } from "@paper-viewer/core/journey";

type Quality = "auto" | "high" | "low";

type Engine = {
  three: typeof ThreeNS;
  scene: ThreeNS.Scene;
  camera: ThreeNS.PerspectiveCamera;
  renderer: ThreeNS.WebGLRenderer;
  controls: OrbitControlsImpl;
  root: ThreeNS.Group;
  selectionRing: ThreeNS.Mesh;
  glowTexture: ThreeNS.Texture;
  focusTarget: ThreeNS.Vector3 | null;
  focusCamera: ThreeNS.Vector3 | null;
  focusUntil: number;
  active: boolean;
  visible: boolean;
};

/**
 * Three.js atlas for canonical Journey resources.
 *
 * One instanced node mesh, one instanced shared ring, one additive glow points
 * cloud, and two line-segment draws for every path edge: the draw-call budget
 * stays small regardless of node count. The renderer is mounted only while the
 * Atlas view is visible and every GPU resource is disposed on unmount.
 */
export function JourneyAtlas({
  nodes,
  edges,
  selectedKey,
  onSelect,
  resetSignal,
  quality,
  reducedMotion,
  fallback,
  ariaLabel,
  regionLabels
}: {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  resetSignal: number;
  quality: Quality;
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
  const framedRef = useRef(false);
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
    nodesByKeyRef.current = new Map(nodes.map((node) => [node.key, node]));
  }, [nodes]);

  // Renderer lifecycle: created once, disposed on unmount.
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

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x070c15, 0.0065);
        const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
        camera.position.set(0, 36, 50);

        const renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          powerPreference: "high-performance"
        });
        renderer.setClearColor(0x000000, 0);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.domElement.className = "block h-full w-full touch-none";
        renderer.domElement.setAttribute("aria-label", ariaLabelRef.current);
        renderer.domElement.setAttribute("role", "img");
        host.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.075;
        controls.rotateSpeed = 0.55;
        controls.zoomSpeed = 0.75;
        controls.minDistance = 8;
        controls.maxDistance = 150;
        controls.maxPolarAngle = Math.PI * 0.48;
        controls.target.set(0, 0, 0);
        controls.update();

        scene.add(new THREE.HemisphereLight(0x8ec9f5, 0x060b14, 1.15));
        const key = new THREE.DirectionalLight(0xf2fbff, 1.6);
        key.position.set(28, 52, 22);
        scene.add(key);
        const turquoise = new THREE.PointLight(0x2dd4bf, 55, 120, 1.7);
        turquoise.position.set(0, 24, -10);
        scene.add(turquoise);
        const lapis = new THREE.PointLight(0x3b82f6, 42, 110, 1.8);
        lapis.position.set(-34, 16, 28);
        scene.add(lapis);

        const root = new THREE.Group();
        scene.add(root);

        // Static floor: a subtle geometric plane, never a data surface.
        const grid = new THREE.GridHelper(150, 30, 0x1b3354, 0x122039);
        const gridMaterial = grid.material as ThreeNS.Material;
        gridMaterial.transparent = true;
        gridMaterial.opacity = 0.42;
        grid.position.y = -3.4;
        scene.add(grid);

        const ground = new THREE.Mesh(
          new THREE.CircleGeometry(60, 96),
          new THREE.MeshBasicMaterial({
            color: 0x0b1b2f,
            transparent: true,
            opacity: 0.34,
            depthWrite: false
          })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -3.45;
        scene.add(ground);

        const selectionRing = new THREE.Mesh(
          new THREE.TorusGeometry(1.55, 0.035, 8, 56),
          new THREE.MeshBasicMaterial({
            color: 0x5eead4,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false
          })
        );
        selectionRing.rotation.x = Math.PI / 2;
        selectionRing.visible = false;
        scene.add(selectionRing);

        const glowTexture = makeGlowTexture(THREE);
        const engine: Engine = {
          three: THREE,
          scene,
          camera,
          renderer,
          controls,
          root,
          selectionRing,
          glowTexture,
          focusTarget: null,
          focusCamera: null,
          focusUntil: 0,
          active: true,
          visible: true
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
        });

        let raf = 0;
        const clock = new THREE.Clock();
        const projected = new THREE.Vector3();
        const tmpColor = new THREE.Color();

        const positionLabel = (
          element: HTMLDivElement | null,
          key: string | null
        ) => {
          if (!element) return;
          const node = key ? nodesByKeyRef.current.get(key) : null;
          if (!node) {
            element.style.opacity = "0";
            return;
          }
          projected.set(node.position.x, node.position.y + 1.35, node.position.z);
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
          clock.getDelta();
          controls.update();

          if (engine.focusTarget && engine.focusCamera) {
            if (performance.now() < engine.focusUntil) {
              controls.target.lerp(engine.focusTarget, 0.09);
              camera.position.lerp(engine.focusCamera, 0.09);
            } else {
              engine.focusTarget = null;
              engine.focusCamera = null;
            }
          }

          const selected = selectedRef.current
            ? nodesByKeyRef.current.get(selectedRef.current)
            : null;
          if (selected) {
            selectionRing.visible = true;
            selectionRing.position.set(
              selected.position.x,
              selected.position.y + 0.05,
              selected.position.z
            );
            const pulse = reducedMotion ? 1 : 1 + Math.sin(clock.elapsedTime * 2.1) * 0.045;
            selectionRing.scale.setScalar(pulse * (selected.shared ? 1.2 : 1));
            (selectionRing.material as ThreeNS.MeshBasicMaterial).opacity =
              reducedMotion ? 0.85 : 0.68 + Math.sin(clock.elapsedTime * 2.1) * 0.22;
          } else {
            selectionRing.visible = false;
          }

          positionLabel(selectedLabelRef.current, selectedRef.current);
          positionLabel(hoveredLabelRef.current, hoveredRef.current);

          renderer.render(scene, camera);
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
          disposeGroup(THREE, root);
          disposeGroup(THREE, scene);
          glowTexture.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
          renderer.domElement.remove();
          engineRef.current = null;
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
    // The camera/scene is intentionally created once; data updates are separate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data lifecycle: rebuilt on filter/selection-independent data changes.
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine) return;
    const { three: THREE, root } = engine;
    disposeGroup(THREE, root);
    root.clear();

    const nodeGeo = new THREE.IcosahedronGeometry(0.82, 1);
    const nodeMat = new THREE.MeshStandardMaterial({
      roughness: 0.34,
      metalness: 0.28,
      emissive: new THREE.Color(0x0d2238),
      emissiveIntensity: 0.95
    });
    const mesh = new THREE.InstancedMesh(nodeGeo, nodeMat, Math.max(nodes.length, 1));
    mesh.count = nodes.length;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const ivory = new THREE.Color(0xf6f0e2);

    nodes.forEach((node, index) => {
      dummy.position.set(node.position.x, node.position.y, node.position.z);
      dummy.scale.setScalar(node.shared ? 1.28 : 1);
      dummy.rotation.set(0.35, index * 0.7, 0.15);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      color.set(node.participants[0]?.color ?? "#94a3b8");
      if (node.shared) color.lerp(ivory, 0.3);
      mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData.nodeKeys = nodes.map((node) => node.key);
    nodeMeshRef.current = mesh;
    nodeKeysRef.current = nodes.map((node) => node.key);
    root.add(mesh);

    const shared = nodes.filter((node) => node.shared);
    if (shared.length > 0) {
      const ringGeo = new THREE.TorusGeometry(1.18, 0.035, 6, 40);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xf6f0e2,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const rings = new THREE.InstancedMesh(ringGeo, ringMat, shared.length);
      shared.forEach((node, index) => {
        dummy.position.set(node.position.x, node.position.y, node.position.z);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        rings.setMatrixAt(index, dummy.matrix);
      });
      rings.instanceMatrix.needsUpdate = true;
      root.add(rings);
    }

    // Soft glow: one additive Points draw for every node.
    if (nodes.length > 0) {
      const positions = new Float32Array(nodes.length * 3);
      const colors = new Float32Array(nodes.length * 3);
      nodes.forEach((node, index) => {
        positions[index * 3] = node.position.x;
        positions[index * 3 + 1] = node.position.y;
        positions[index * 3 + 2] = node.position.z;
        color.set(node.participants[0]?.color ?? "#94a3b8");
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      });
      const glowGeo = new THREE.BufferGeometry();
      glowGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      glowGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const glowMat = new THREE.PointsMaterial({
        size: 6.4,
        map: engine.glowTexture,
        vertexColors: true,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true
      });
      root.add(new THREE.Points(glowGeo, glowMat));
    }

    // All path segments in a single line-segment geometry.
    if (edges.length > 0) {
      const positions: number[] = [];
      const colors: number[] = [];
      for (const edge of edges) {
        const samples = edgeSamples(THREE, edge, 8);
        color.set(edge.color);
        for (let index = 0; index < samples.length - 1; index += 1) {
          const a = samples[index]!;
          const b = samples[index + 1]!;
          positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
          colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
        }
      }
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      lineGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      const glowLines = new THREE.LineSegments(
        lineGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.3,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        })
      );
      root.add(glowLines);
      const coreLines = new THREE.LineSegments(
        lineGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.72,
          depthWrite: false
        })
      );
      root.add(coreLines);
    }

    // Region guides: a spatial grammar, not decoration.
    const regionRadii = [12, 21, 30, 40];
    for (const radius of regionRadii) {
      const points: ThreeNS.Vector3[] = [];
      for (let index = 0; index <= 96; index += 1) {
        const angle = (index / 96) * Math.PI * 2;
        points.push(new THREE.Vector3(Math.cos(angle) * radius, -3.35, Math.sin(angle) * radius));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({
        color: 0x2a4a70,
        transparent: true,
        opacity: 0.35
      });
      root.add(new THREE.Line(geometry, material));
    }

    const regionAnchors: Array<{ type: JourneyEntityTypeValue; radius: number }> = [
      { type: "TOPIC", radius: 0 },
      { type: "PAPER", radius: 12 },
      { type: "FINDING", radius: 21 },
      { type: "REPORT", radius: 30 },
      { type: "TASK", radius: 40 }
    ];
    for (const anchor of regionAnchors) {
      if (!nodes.some((node) => node.entityType === anchor.type)) continue;
      const label = makeRegionLabel(
        THREE,
        regionLabelsRef.current[anchor.type] ?? anchor.type
      );
      label.position.set(0, -2.7, anchor.radius === 0 ? 0 : -anchor.radius);
      root.add(label);
    }

    if (!framedRef.current && nodes.length > 0) {
      framedRef.current = true;
      const extent = Math.max(
        ...nodes.map((node) => Math.hypot(node.position.x, node.position.z)),
        18
      );
      const distance = Math.min(118, Math.max(34, extent * 1.55));
      engine.camera.position.set(0, distance * 0.62, distance * 0.9);
      engine.controls.target.set(0, 0, 0);
      engine.controls.update();
    }

    engine.focusTarget = null;
    engine.focusCamera = null;
    engine.focusUntil = 0;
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
    const offset = new THREE.Vector3(0, 11, 18);
    engine.focusTarget = focus;
    engine.focusCamera = focus.clone().add(offset);
    engine.focusUntil = performance.now() + 1200;
    controls.target.copy(focus);
  }, [selectedNode]);

  // Reset signal.
  useEffect(() => {
    if (resetSignal === 0) return;
    const engine = engineRef.current;
    if (!engine) return;
    const { three: THREE, camera, controls } = engine;
    engine.focusTarget = new THREE.Vector3(0, 0, 0);
    engine.focusCamera = new THREE.Vector3(0, 48, 64);
    engine.focusUntil = performance.now() + 900;
    controls.target.copy(engine.focusTarget);
    camera.position.copy(engine.focusCamera);
  }, [resetSignal]);

  // Adaptive resolution without recreating the context.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const dpr = window.devicePixelRatio || 1;
    const limit = quality === "high" ? 2 : quality === "low" ? 1.15 : 1.5;
    engine.renderer.setPixelRatio(Math.min(dpr, limit));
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
            className="pointer-events-none absolute z-10 max-w-[240px] rounded-md border border-accent/30 bg-canvas/85 px-2.5 py-1.5 text-xs shadow-overlay backdrop-blur"
            ref={selectedLabelRef}
            style={{ left: 0, top: 0, opacity: 0 }}
          >
            <span className="block truncate font-medium text-ink">{selectedNode?.title}</span>
            <span className="mt-0.5 block text-[10px] uppercase tracking-wide text-accent">
              {selectedNode?.entityType}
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

function makeRegionLabel(THREE: typeof ThreeNS, text: string): ThreeNS.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, 512, 96);
    context.font = "600 30px Inter, Segoe UI, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "rgba(154,171,196,0.72)";
    context.fillText(text.toUpperCase(), 256, 44);
    context.strokeStyle = "rgba(94,234,212,0.45)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(206, 74);
    context.lineTo(306, 74);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    opacity: 0.9
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(15, 2.8, 1);
  return sprite;
}


function edgeSamples(
  THREE: typeof ThreeNS,
  edge: AtlasEdge,
  segments: number
): ThreeNS.Vector3[] {
  const from = new THREE.Vector3(
    edge.fromPosition.x,
    edge.fromPosition.y + 0.3,
    edge.fromPosition.z
  );
  const to = new THREE.Vector3(edge.toPosition.x, edge.toPosition.y + 0.3, edge.toPosition.z);
  const distance = from.distanceTo(to);
  const control = from
    .clone()
    .add(to)
    .multiplyScalar(0.5)
    .add(new THREE.Vector3(0, 1.3 + distance * 0.045, 0));
  const curve = new THREE.QuadraticBezierCurve3(from, control, to);
  return curve.getPoints(segments);
}

function makeGlowTexture(THREE: typeof ThreeNS): ThreeNS.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.22, "rgba(255,255,255,0.55)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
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

function disposeMaterial(material: ThreeNS.Material): void {
  const candidate = material as ThreeNS.Material & { map?: ThreeNS.Texture | null };
  if (candidate.map && candidate.map !== undefined) {
    // The shared glow texture is owned by the engine; do not dispose it here.
    if (candidate.type !== "PointsMaterial") candidate.map.dispose();
  }
  material.dispose();
}
