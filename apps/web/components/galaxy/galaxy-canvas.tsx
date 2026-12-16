"use client";

import { useEffect, useRef, useState } from "react";
import type * as ThreeNS from "three";
import type { OrbitControls as OrbitControlsImpl } from "three/examples/jsm/controls/OrbitControls.js";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import {
  RELATIONSHIP_STYLE,
  nodeRadius,
  type GalaxyCameraCommand,
  type GalaxyCameraState,
  type GalaxyPosition
} from "@/lib/galaxy/model";

type NodeObject = {
  mesh: ThreeNS.Mesh;
  glow: ThreeNS.Sprite;
  material: ThreeNS.MeshStandardMaterial;
  label: ThreeNS.Sprite;
  labelMaterial: ThreeNS.SpriteMaterial;
  labelTexture: ThreeNS.CanvasTexture;
  paperId: string;
};

type EdgeObject = {
  line: ThreeNS.Line;
  material: ThreeNS.LineBasicMaterial;
  arrow?: ThreeNS.Mesh;
};

type Engine = {
  three: typeof ThreeNS;
  renderer: ThreeNS.WebGLRenderer;
  scene: ThreeNS.Scene;
  camera: ThreeNS.PerspectiveCamera;
  controls: OrbitControlsImpl;
  nodeGroup: ThreeNS.Group;
  edgeGroup: ThreeNS.Group;
  stars: ThreeNS.Points;
  nodes: Map<string, NodeObject>;
  edges: EdgeObject[];
  raycaster: ThreeNS.Raycaster;
  pointer: ThreeNS.Vector2;
  animation?: {
    startedAt: number;
    duration: number;
    fromPosition: ThreeNS.Vector3;
    toPosition: ThreeNS.Vector3;
    fromTarget: ThreeNS.Vector3;
    toTarget: ThreeNS.Vector3;
  } | undefined;
  glowTexture: ThreeNS.Texture;
  fitFactor: number;
  software: boolean;
  disposed: boolean;
};

function makeGlowTexture(THREE: typeof ThreeNS): ThreeNS.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255,255,255,0.95)");
    gradient.addColorStop(0.25, "rgba(255,255,255,0.5)");
    gradient.addColorStop(0.55, "rgba(255,255,255,0.12)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(canvas);
}

function makeLabelTexture(
  THREE: typeof ThreeNS,
  text: string,
  accent: string
): ThreeNS.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = '600 34px Inter, "Segoe UI", sans-serif';
    context.textBaseline = "middle";
    context.fillStyle = "rgba(4, 8, 16, 0.72)";
    const maxWidth = 480;
    const label = text.length > 38 ? `${text.slice(0, 36)}…` : text;
    const metrics = context.measureText(label);
    const width = Math.min(maxWidth, metrics.width + 26);
    context.beginPath();
    if (typeof context.roundRect === "function") context.roundRect(4, 18, width, 60, 16);
    else context.rect(4, 18, width, 60);
    context.fill();
    context.strokeStyle = accent;
    context.globalAlpha = 0.45;
    context.lineWidth = 2;
    context.stroke();
    context.globalAlpha = 1;
    context.fillStyle = "#eef4fb";
    context.fillText(label, 18, 50, maxWidth - 20);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function makeNebulaTexture(THREE: typeof ThreeNS, colorA: string, colorB: string): ThreeNS.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 64);
    gradient.addColorStop(0, colorA);
    gradient.addColorStop(0.45, colorB);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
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

function disposeObject(THREE: typeof ThreeNS, object: ThreeNS.Object3D | undefined): void {
  if (!object) return;
  object.traverse((child: ThreeNS.Object3D) => {
    const mesh = child as ThreeNS.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = (mesh as unknown as { material?: ThreeNS.Material | ThreeNS.Material[] }).material;
    if (Array.isArray(material)) material.forEach((item) => item.dispose());
    else if (material) material.dispose();
  });
  if (object.parent) object.parent.remove(object);
}

function curvePoint(
  THREE: typeof ThreeNS,
  source: ThreeNS.Vector3,
  target: ThreeNS.Vector3,
  t: number,
  bend: number,
  output: ThreeNS.Vector3
): ThreeNS.Vector3 {
  const mid = source.clone().add(target).multiplyScalar(0.5);
  const direction = target.clone().sub(source);
  const perpendicular = new THREE.Vector3(-direction.z, 0.35 + Math.abs(direction.y) * 0.1, direction.x);
  if (perpendicular.lengthSq() > 0) perpendicular.normalize();
  const control = mid.add(perpendicular.multiplyScalar(bend));
  const oneMinus = 1 - t;
  return output
    .copy(source)
    .multiplyScalar(oneMinus * oneMinus)
    .addScaledVector(control, 2 * oneMinus * t)
    .addScaledVector(target, t * t);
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
  const [engineTick, setEngineTick] = useState(0);
  const callbacksRef = useRef({ onSelect, onHover, onCameraState, onWebGLUnavailable });
  callbacksRef.current = { onSelect, onHover, onCameraState, onWebGLUnavailable };
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  // Engine creation: dynamic import keeps Three.js out of the initial SSR bundle.
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        if (cancelled) return;
        let renderer: ThreeNS.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: false,
            powerPreference: "high-performance"
          });
        } catch {
          callbacksRef.current.onWebGLUnavailable();
          return;
        }
        const software = detectSoftwareRenderer(renderer);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, software ? 1 : 1.5));
        renderer.setClearColor(0x040812, 1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        const scene = new THREE.Scene();
        scene.fog = new THREE.FogExp2(0x040812, 0.024);
        const initialAspect =
          Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
        const initialFit =
          initialAspect < 0.75 ? Math.min(2.1, 1 / Math.max(initialAspect, 0.3)) : 1;
        const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 260);
        camera.position.set(0, 6 * initialFit, 18 * initialFit);
        const controls = new OrbitControls(camera, canvas);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.rotateSpeed = 0.5;
        controls.panSpeed = 0.7;
        controls.zoomSpeed = 0.75;
        controls.minDistance = 2.2;
        controls.maxDistance = 42;
        controls.target.set(0, 0, 0);

        scene.add(new THREE.AmbientLight(0xb9c9ea, 0.62));
        const keyLight = new THREE.PointLight(0xfff2d6, 55, 80, 2);
        keyLight.position.set(5, 7, 6);
        scene.add(keyLight);
        const rimLight = new THREE.PointLight(0x5eead4, 28, 70, 2);
        rimLight.position.set(-8, -3, -7);
        scene.add(rimLight);

        // Restrained starfield + two low-opacity nebula sprites.
        const starCount = software ? 420 : 900;
        const positionsArray = new Float32Array(starCount * 3);
        for (let index = 0; index < starCount; index += 1) {
          const seed = (index * 9301 + 49297) % 233280;
          const u = seed / 233280;
          const v = ((index * 233) % 97) / 97;
          const w = ((index * 389) % 193) / 193;
          const radius = 45 + u * 60;
          const theta = v * Math.PI * 2;
          const phi = Math.acos(2 * w - 1);
          positionsArray[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
          positionsArray[index * 3 + 1] = radius * Math.cos(phi);
          positionsArray[index * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
        }
        const starGeometry = new THREE.BufferGeometry();
        starGeometry.setAttribute("position", new THREE.BufferAttribute(positionsArray, 3));
        const starMaterial = new THREE.PointsMaterial({
          color: 0xcfe0ff,
          size: software ? 0.32 : 0.22,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.72,
          depthWrite: false
        });
        const stars = new THREE.Points(starGeometry, starMaterial);
        scene.add(stars);

        const nebulaSpecs: Array<{ position: [number, number, number]; scale: number; a: string; b: string }> = [
          { position: [-18, 8, -26], scale: 46, a: "rgba(94,234,212,0.16)", b: "rgba(30,64,120,0.06)" },
          { position: [22, -7, -30], scale: 52, a: "rgba(96,165,250,0.15)", b: "rgba(64,32,96,0.05)" }
        ];
        const nebulaTextures: ThreeNS.CanvasTexture[] = [];
        for (const spec of nebulaSpecs) {
          const texture = makeNebulaTexture(THREE, spec.a, spec.b);
          nebulaTextures.push(texture);
          const sprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: texture,
              transparent: true,
              opacity: software ? 0.5 : 0.75,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          sprite.position.set(...spec.position);
          sprite.scale.set(spec.scale, spec.scale, 1);
          scene.add(sprite);
        }

        const nodeGroup = new THREE.Group();
        const edgeGroup = new THREE.Group();
        scene.add(edgeGroup);
        scene.add(nodeGroup);

        const engine: Engine = {
          three: THREE,
          renderer,
          scene,
          camera,
          controls,
          nodeGroup,
          edgeGroup,
          stars,
          nodes: new Map(),
          edges: [],
          raycaster: new THREE.Raycaster(),
          pointer: new THREE.Vector2(),
          glowTexture: makeGlowTexture(THREE),
          fitFactor: initialFit,
          software,
          disposed: false
        };
        engineRef.current = engine;
        setEngineTick((value) => value + 1);

        const resize = () => {
          if (engine.disposed) return;
          const width = Math.max(1, container.clientWidth);
          const height = Math.max(1, container.clientHeight);
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          const aspect = Math.max(width, 1) / Math.max(height, 1);
          engine.fitFactor =
            aspect < 0.75 ? Math.min(2.1, 1 / Math.max(aspect, 0.3)) : 1;
          if (software) renderer.setPixelRatio(1);
        };
        resize();
        const observer =
          typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        observer?.observe(container);
        window.addEventListener("resize", resize);

        const emitCameraState = () => {
          callbacksRef.current.onCameraState({
            position: [camera.position.x, camera.position.y, camera.position.z],
            target: [controls.target.x, controls.target.y, controls.target.z]
          });
        };
        controls.addEventListener("end", emitCameraState);
        emitCameraState();

        const updatePointer = (event: PointerEvent) => {
          const rect = canvas.getBoundingClientRect();
          engine.pointer.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
          engine.pointer.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
        };
        const pickNode = (): string | null => {
          engine.raycaster.setFromCamera(engine.pointer, camera);
          const meshes = [...engine.nodes.values()].map((entry) => entry.mesh);
          const hits = engine.raycaster.intersectObjects(meshes, false);
          const hit = hits[0]?.object;
          const paperId = hit?.userData?.paperId;
          return typeof paperId === "string" ? paperId : null;
        };
        const onPointerMove = (event: PointerEvent) => {
          updatePointer(event);
          const hit = pickNode();
          canvas.style.cursor = hit ? "pointer" : "grab";
          callbacksRef.current.onHover(hit);
        };
        const onPointerLeave = () => {
          callbacksRef.current.onHover(null);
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
        canvas.addEventListener("pointermove", onPointerMove);
        canvas.addEventListener("pointerleave", onPointerLeave);
        canvas.addEventListener("pointerdown", onPointerDown);
        canvas.addEventListener("pointerup", onPointerUp);

        let animationFrame = 0;
        const clock = new THREE.Clock();
        const temp = new THREE.Vector3();
        const render = () => {
          if (engine.disposed) return;
          animationFrame = requestAnimationFrame(render);
          if (document.hidden) return;
          const delta = Math.min(clock.getDelta(), 0.05);

          if (engine.animation) {
            const animation = engine.animation;
            const elapsed = performance.now() - animation.startedAt;
            const progress = animation.duration <= 0 ? 1 : Math.min(1, elapsed / animation.duration);
            const eased = 1 - Math.pow(1 - progress, 3);
            camera.position.lerpVectors(animation.fromPosition, animation.toPosition, eased);
            controls.target.lerpVectors(animation.fromTarget, animation.toTarget, eased);
            if (progress >= 1) {
              engine.animation = undefined;
              emitCameraState();
            }
          }

          if (!reducedMotion) {
            stars.rotation.y += delta * 0.008;
          }
          controls.update();

          const cameraDistance = camera.position.distanceTo(controls.target);
          for (const entry of engine.nodes.values()) {
            const position = entry.mesh.position;
            const isNear =
              camera.position.distanceTo(position) < Math.max(13, cameraDistance * 0.95);
            const isImportant =
              entry.paperId === focalId ||
              entry.paperId === selectedId ||
              entry.paperId === hoveredId;
            const opacity = isImportant ? 0.95 : isNear && cameraDistance < 24 ? 0.55 : 0;
            entry.labelMaterial.opacity = opacity;
            entry.label.visible = opacity > 0.02;
            const pulse = isImportant || entry.paperId === focalId ? 1 : 0.6;
            entry.glow.material.opacity = reducedMotion ? pulse : pulse * (0.85 + Math.sin(temp.x + clock.elapsedTime * 1.5) * 0.08);
          }

          renderer.render(scene, camera);
        };
        render();

        (engine as Engine & { __cleanup?: () => void }).__cleanup = () => {
          cancelAnimationFrame(animationFrame);
          observer?.disconnect();
          window.removeEventListener("resize", resize);
          canvas.removeEventListener("pointermove", onPointerMove);
          canvas.removeEventListener("pointerleave", onPointerLeave);
          canvas.removeEventListener("pointerdown", onPointerDown);
          canvas.removeEventListener("pointerup", onPointerUp);
          controls.removeEventListener("end", emitCameraState);
          controls.dispose();
          disposeObject(THREE, nodeGroup);
          disposeObject(THREE, edgeGroup);
          disposeObject(THREE, stars);
          nebulaTextures.forEach((texture) => texture.dispose());
          engine.glowTexture.dispose();
          renderer.dispose();
          engine.disposed = true;
          if (engineRef.current === engine) engineRef.current = null;
        };
      } catch {
        if (!cancelled) callbacksRef.current.onWebGLUnavailable();
      }
    })();

    return () => {
      cancelled = true;
      const engine = engineRef.current as (Engine & { __cleanup?: () => void }) | null;
      engine?.__cleanup?.();
      engineRef.current = null;
    };
    // Engine is created once per mount; graph data updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Graph objects update.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const THREE = engine.three;
    const glowTexture = engine.glowTexture;
    const degree = new Map<string, number>();
    for (const edge of edges) {
      degree.set(edge.sourcePaperId, (degree.get(edge.sourcePaperId) ?? 0) + 1);
      degree.set(edge.targetPaperId, (degree.get(edge.targetPaperId) ?? 0) + 1);
    }
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const colorByNode = new Map<string, string>();
    for (const node of nodeById.values()) colorByNode.set(node.id, "#f6f0e2");
    for (const edge of edges) {
      const style = RELATIONSHIP_STYLE[edge.type];
      const other = edge.sourcePaperId === focalId ? edge.targetPaperId : edge.sourcePaperId;
      if (other !== focalId) colorByNode.set(other, style.color);
      if (edge.sourcePaperId === focalId) colorByNode.set(edge.targetPaperId, style.color);
      if (edge.targetPaperId === focalId) colorByNode.set(edge.sourcePaperId, style.color);
    }

    for (const entry of engine.nodes.values()) {
      entry.mesh.geometry.dispose();
      entry.material.dispose();
      entry.glow.material.dispose();
      entry.labelMaterial.dispose();
      entry.labelTexture.dispose();
      engine.nodeGroup.remove(entry.mesh, entry.glow, entry.label);
    }
    engine.nodes.clear();
    for (const edge of engine.edges) {
      edge.line.geometry.dispose();
      edge.material.dispose();
      if (edge.arrow) {
        edge.arrow.geometry.dispose();
        (edge.arrow.material as ThreeNS.Material).dispose();
      }
      engine.edgeGroup.remove(edge.line);
      if (edge.arrow) engine.edgeGroup.remove(edge.arrow);
    }
    engine.edges = [];

    for (const node of nodes) {
      const position = positions.get(node.id) ?? { x: 0, y: 0, z: 0 };
      const isFocal = node.id === focalId;
      const radius = nodeRadius(node, isFocal, degree.get(node.id) ?? 0);
      const geometry = new THREE.SphereGeometry(radius, 20, 20);
      const color = new THREE.Color(colorByNode.get(node.id) ?? "#8fb6e8");
      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color.clone().multiplyScalar(isFocal ? 0.32 : 0.16),
        emissiveIntensity: 1,
        roughness: 0.46,
        metalness: 0.18
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(position.x, position.y, position.z);
      mesh.userData.paperId = node.id;

      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture,
        color,
        transparent: true,
        opacity: isFocal ? 0.9 : 0.45,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const glow = new THREE.Sprite(glowMaterial);
      glow.position.copy(mesh.position);
      const glowScale = radius * (isFocal ? 6.4 : 4.2);
      glow.scale.set(glowScale, glowScale, 1);
      glow.raycast = () => undefined;

      const labelTexture = makeLabelTexture(
        THREE,
        node.title,
        isFocal ? "#f6f0e2" : colorByNode.get(node.id) ?? "#5eead4"
      );
      const labelMaterial = new THREE.SpriteMaterial({
        map: labelTexture,
        transparent: true,
        opacity: isFocal ? 0.95 : 0,
        depthTest: false,
        depthWrite: false
      });
      const label = new THREE.Sprite(labelMaterial);
      label.position.set(position.x, position.y + radius + 0.42, position.z);
      const labelWidth = Math.max(1.8, Math.min(3.1, node.title.length * 0.055));
      label.scale.set(labelWidth, labelWidth * (96 / 512), 1);
      label.renderOrder = 5;
      label.raycast = () => undefined;

      engine.nodeGroup.add(mesh, glow, label);
      engine.nodes.set(node.id, {
        mesh,
        glow,
        material,
        label,
        labelMaterial,
        labelTexture,
        paperId: node.id
      });
    }

    for (const edge of edges) {
      const sourceNode = nodeById.get(edge.sourcePaperId);
      const targetNode = nodeById.get(edge.targetPaperId);
      if (!sourceNode || !targetNode) continue;
      const sourcePos = positions.get(edge.sourcePaperId);
      const targetPos = positions.get(edge.targetPaperId);
      if (!sourcePos || !targetPos) continue;
      const source = new THREE.Vector3(sourcePos.x, sourcePos.y, sourcePos.z);
      const target = new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z);
      const style = RELATIONSHIP_STYLE[edge.type];
      const bend =
        (edge.type === "CITES" ? 0.45 : 0.8) *
        (edge.sourcePaperId < edge.targetPaperId ? 1 : -1) *
        (0.5 + ((edge.id.charCodeAt(0) % 7) / 10));
      const points: ThreeNS.Vector3[] = [];
      for (let step = 0; step <= 24; step += 1) {
        points.push(
          curvePoint(THREE, source, target, step / 24, bend, new THREE.Vector3())
        );
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const dashed = style.dash.length > 0;
      const material = dashed
        ? (new THREE.LineDashedMaterial({
            color: style.color,
            transparent: true,
            opacity: 0.68,
            dashSize: style.dash[0] ?? 0.5,
            gapSize: style.dash[1] ?? 2
          }) as unknown as ThreeNS.LineBasicMaterial)
        : new THREE.LineBasicMaterial({
            color: style.color,
            transparent: true,
            opacity: edge.type === "CITES" ? 0.62 : 0.5
          });
      const line = new THREE.Line(geometry, material);
      if (dashed) (line as ThreeNS.Line & { computeLineDistances(): void }).computeLineDistances();
      engine.edgeGroup.add(line);
      let arrow: ThreeNS.Mesh | undefined;
      if (edge.type === "CITES") {
        const tip = curvePoint(THREE, source, target, 0.86, bend, new THREE.Vector3());
        const prev = curvePoint(THREE, source, target, 0.78, bend, new THREE.Vector3());
        const direction = tip.clone().sub(prev).normalize();
        arrow = new THREE.Mesh(
          new THREE.ConeGeometry(0.11, 0.34, 8),
          new THREE.MeshBasicMaterial({ color: style.color, transparent: true, opacity: 0.8 })
        );
        arrow.position.copy(tip);
        arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        engine.edgeGroup.add(arrow);
      }
      engine.edges.push({ line, material, ...(arrow ? { arrow } : {}) });
    }
  }, [nodes, edges, positions, focalId, engineTick]);

  // Highlight state updates without rebuilding geometry.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    for (const entry of engine.nodes.values()) {
      const isSelected = entry.paperId === selectedId;
      const isFocal = entry.paperId === focalId;
      const isHovered = entry.paperId === hoveredId;
      const baseEmissive = isFocal ? 0.34 : 0.16;
      entry.material.emissiveIntensity = isSelected ? 2.1 : isHovered ? 1.6 : isFocal ? 1.35 : baseEmissive;
      const radius = entry.mesh.geometry.boundingSphere?.radius ?? 0.4;
      const glowScale = radius * (isSelected || isFocal ? 6.4 : isHovered ? 5.2 : 4.2);
      entry.glow.scale.set(glowScale, glowScale, 1);
    }
  }, [selectedId, hoveredId, focalId, nodes, engineTick]);

  // Camera commands with interruption handling (latest command wins).
  useEffect(() => {
    if (!cameraCommand) return;
    const engine = engineRef.current;
    if (!engine) return;
    const THREE = engine.three;
    const { camera, controls } = engine;
    const currentPosition = camera.position.clone();
    const currentTarget = controls.target.clone();
    let toPosition = currentPosition.clone();
    let toTarget = currentTarget.clone();

    if (cameraCommand.kind === "focus" && cameraCommand.paperId) {
      const targetPos = positions.get(cameraCommand.paperId);
      if (!targetPos) return;
      const nodePos = new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z);
      const offset = camera.position.clone().sub(controls.target);
      const distance = Math.max(8, Math.min(offset.length(), 18 * engine.fitFactor));
      if (offset.lengthSq() < 0.001) offset.set(0, 1.6, 4.2);
      offset.normalize().multiplyScalar(distance);
      toTarget = nodePos;
      toPosition = nodePos.clone().add(offset);
    } else if (cameraCommand.kind === "restore" && cameraCommand.state) {
      const state = cameraCommand.state;
      toPosition = new THREE.Vector3(...state.position);
      toTarget = new THREE.Vector3(...state.target);
    } else if (cameraCommand.kind === "zoom") {
      const factor = cameraCommand.factor ?? 1;
      const offset = camera.position.clone().sub(controls.target).multiplyScalar(factor);
      const distance = Math.max(2.2, Math.min(42, offset.length()));
      offset.setLength(distance);
      toPosition = controls.target.clone().add(offset);
      toTarget = controls.target.clone();
    } else if (cameraCommand.kind === "reset") {
      toPosition = new THREE.Vector3(0, 6 * engine.fitFactor, 18 * engine.fitFactor);
      toTarget = new THREE.Vector3(0, 0, 0);
    }

    if (reducedMotion) {
      engine.animation = undefined;
      camera.position.copy(toPosition);
      controls.target.copy(toTarget);
      controls.update();
      callbacksRef.current.onCameraState({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z]
      });
    } else {
      engine.animation = {
        startedAt: performance.now(),
        duration: 560,
        fromPosition: currentPosition,
        fromTarget: currentTarget,
        toPosition,
        toTarget
      };
    }
  }, [cameraCommand, positions, reducedMotion, engineTick]);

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
