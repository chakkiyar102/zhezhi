"use client";

import React, { useMemo, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import {
  ContactShadows,
  Edges,
  OrbitControls,
  TransformControls,
} from "@react-three/drei";
import * as THREE from "three";
import type { DecalSpec, FaceName, PapercraftModel, PartSpec } from "@/core/schema";
import type { PackedSheet } from "@/core/packer";

export interface SceneItem {
  id: string;
  model: PapercraftModel;
  /** World placement in scene units [x, y, z] */
  position: [number, number, number];
  /** Rotation around Y in radians */
  rotationY: number;
  /** Uniform scale factor (1 = 100%) */
  scale: number;
}

export type GizmoMode = "off" | "translate" | "rotate" | "scale";
export type ShadingMode = "contour" | "flat";

interface Viewport3DProps {
  items: SceneItem[];
  activeItemId: string;
  activeSheets: PackedSheet[];
  selectedPartId: string | null;
  onSelectItem: (itemId: string) => void;
  onSelectPart: (partId: string | null) => void;
  onTransformItem: (
    itemId: string,
    next: { position: [number, number, number]; rotationY: number; scale: number }
  ) => void;
  /** 0 = flat on cut sheets, 1 = fully folded and assembled */
  foldProgress: number;
  gizmoMode: GizmoMode;
  shadingMode: ShadingMode;
}

const SCALE = 0.025; // mm -> 3D world units

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Deterministic fast hash for procedural cardstock micro-grain (fBM-inspired) */
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

let cachedPaperBump: THREE.CanvasTexture | null = null;
function getPaperBumpTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  if (cachedPaperBump) return cachedPaperBump;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Two-octave procedural paper fiber noise
      const n1 = hash2(x, y);
      const n2 = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const v = Math.round((0.55 * n1 + 0.45 * n2) * 255);
      const idx = (y * size + x) * 4;
      img.data[idx] = v;
      img.data[idx + 1] = v;
      img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  cachedPaperBump = tex;
  return tex;
}

/**
 * Generates a procedural cardstock + crease-AO + directional contour texture
 * with decals baked in so every folded face has tactile depth and contour shading.
 */
function createFaceTexture(
  baseColor: string,
  decals: DecalSpec[] | undefined,
  contourShading: boolean
): THREE.CanvasTexture | null {
  if (!contourShading && (!decals || decals.length === 0)) return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  if (contourShading) {
    // Subtle top-left sunlight contour gradient
    const lightGrad = ctx.createLinearGradient(0, 0, size, size);
    lightGrad.addColorStop(0, "rgba(255, 250, 240, 0.13)");
    lightGrad.addColorStop(0.5, "rgba(255, 255, 255, 0)");
    lightGrad.addColorStop(1, "rgba(18, 16, 14, 0.12)");
    ctx.fillStyle = lightGrad;
    ctx.fillRect(0, 0, size, size);
  }

  // Draw decals cleanly
  if (decals) {
    for (const d of decals) {
      ctx.fillStyle = d.color;
      const cx = d.x * size;
      const cy = d.y * size;
      const dw = d.w * size;
      const dh = d.h * size;

      if (d.type === "circle") {
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(dw, dh) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.type === "oval") {
        ctx.beginPath();
        ctx.ellipse(cx, cy, dw / 2, dh / 2, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.type === "line") {
        ctx.strokeStyle = d.color;
        ctx.lineWidth = Math.max(3, dh * 0.25);
        ctx.beginPath();
        ctx.moveTo(cx - dw / 2, cy);
        ctx.lineTo(cx + dw / 2, cy);
        ctx.stroke();
      } else {
        ctx.fillRect(cx - dw / 2, cy - dh / 2, dw, dh);
      }
    }
  }

  if (contourShading) {
    // Fold-crease ambient occlusion along all 4 edges (gives sculptural paper depth)
    const aoSize = 22;
    const topAo = ctx.createLinearGradient(0, 0, 0, aoSize);
    topAo.addColorStop(0, "rgba(10, 10, 10, 0.16)");
    topAo.addColorStop(1, "rgba(10, 10, 10, 0)");
    ctx.fillStyle = topAo;
    ctx.fillRect(0, 0, size, aoSize);

    const botAo = ctx.createLinearGradient(0, size, 0, size - aoSize);
    botAo.addColorStop(0, "rgba(10, 10, 10, 0.2)");
    botAo.addColorStop(1, "rgba(10, 10, 10, 0)");
    ctx.fillStyle = botAo;
    ctx.fillRect(0, size - aoSize, size, aoSize);

    const leftAo = ctx.createLinearGradient(0, 0, aoSize, 0);
    leftAo.addColorStop(0, "rgba(10, 10, 10, 0.14)");
    leftAo.addColorStop(1, "rgba(10, 10, 10, 0)");
    ctx.fillStyle = leftAo;
    ctx.fillRect(0, 0, aoSize, size);

    const rightAo = ctx.createLinearGradient(size, 0, size - aoSize, 0);
    rightAo.addColorStop(0, "rgba(10, 10, 10, 0.18)");
    rightAo.addColorStop(1, "rgba(10, 10, 10, 0)");
    ctx.fillStyle = rightAo;
    ctx.fillRect(size - aoSize, 0, aoSize, size);

    // Subtle paper-edge rim highlight on top & left fold creases
    ctx.strokeStyle = "rgba(255, 252, 244, 0.22)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1, size - 1);
    ctx.lineTo(1, 1);
    ctx.lineTo(size - 1, 1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWedgeGeometry(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, -h / 2);
  shape.lineTo(d / 2, -h / 2);
  shape.lineTo(-d / 2, h / 2);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: false,
  });
  geom.translate(0, 0, -w / 2);
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function FoldableBox({
  part,
  foldT,
  edgeColor,
  contourShading,
  onSelect,
}: {
  part: PartSpec;
  foldT: number;
  edgeColor: string;
  contourShading: boolean;
  onSelect: () => void;
}) {
  const w = part.width * SCALE;
  const h = part.height * SCALE;
  const d = part.depth * SCALE;
  const a = foldT * (Math.PI / 2);

  const mats = useMemo(() => {
    const bump = contourShading ? getPaperBumpTexture() : null;
    const names: FaceName[] = ["bottom", "front", "top", "back", "left", "right"];
    const out: Record<string, THREE.MeshStandardMaterial> = {};
    for (const n of names) {
      const col = part.faceColors?.[n] ?? part.color;
      const decals = part.decals?.filter((dc) => dc.face === n);
      const map = createFaceTexture(col, decals, contourShading);
      out[n] = new THREE.MeshStandardMaterial({
        color: map ? "#ffffff" : col,
        map: map ?? undefined,
        bumpMap: bump ?? undefined,
        bumpScale: contourShading ? 0.008 : 0,
        roughness: contourShading ? 0.92 : 0.85,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
    }
    return out;
  }, [part, contourShading]);

  return (
    <group
      position={[0, lerp(0.008, -h / 2, foldT), 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Bottom face */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        material={mats.bottom}
        castShadow
        receiveShadow
      >
        <planeGeometry args={[w, d]} />
        <Edges color={edgeColor} />
      </mesh>

      {/* Front face hinged at +Z edge (folds right-side up!) */}
      <group position={[0, 0, d / 2]} rotation={[-a, 0, 0]}>
        <mesh
          position={[0, 0, h / 2]}
          rotation={[Math.PI / 2, 0, 0]}
          material={mats.front}
          castShadow
          receiveShadow
        >
          <planeGeometry args={[w, h]} />
          <Edges color={edgeColor} />
        </mesh>

        {/* Top face */}
        <group position={[0, 0, h]} rotation={[-a, 0, 0]}>
          <mesh
            position={[0, 0, d / 2]}
            rotation={[Math.PI / 2, 0, 0]}
            material={mats.top}
            castShadow
            receiveShadow
          >
            <planeGeometry args={[w, d]} />
            <Edges color={edgeColor} />
          </mesh>
        </group>
      </group>

      {/* Back face */}
      <group position={[0, 0, -d / 2]} rotation={[a, 0, 0]}>
        <mesh
          position={[0, 0, -h / 2]}
          rotation={[Math.PI / 2, 0, Math.PI]}
          material={mats.back}
          castShadow
          receiveShadow
        >
          <planeGeometry args={[w, h]} />
          <Edges color={edgeColor} />
        </mesh>
      </group>

      {/* Left face */}
      <group position={[-w / 2, 0, 0]} rotation={[0, 0, -a]}>
        <mesh
          position={[-h / 2, 0, 0]}
          rotation={[-Math.PI / 2, 0, -Math.PI / 2]}
          material={mats.left}
          castShadow
          receiveShadow
        >
          <planeGeometry args={[d, h]} />
          <Edges color={edgeColor} />
        </mesh>
      </group>

      {/* Right face */}
      <group position={[w / 2, 0, 0]} rotation={[0, 0, a]}>
        <mesh
          position={[h / 2, 0, 0]}
          rotation={[-Math.PI / 2, 0, Math.PI / 2]}
          material={mats.right}
          castShadow
          receiveShadow
        >
          <planeGeometry args={[d, h]} />
          <Edges color={edgeColor} />
        </mesh>
      </group>
    </group>
  );
}

function AnimatedPart({
  part,
  sheetSlotPos,
  foldProgress,
  isSelected,
  contourShading,
  onSelect,
}: {
  part: PartSpec;
  sheetSlotPos: [number, number, number];
  foldProgress: number;
  isSelected: boolean;
  contourShading: boolean;
  onSelect: () => void;
}) {
  const foldT = smoothstep(0.0, 0.55, foldProgress);
  const assembleT = smoothstep(0.55, 1.0, foldProgress);

  const w = part.width * SCALE;
  const h = part.height * SCALE;
  const d = part.depth * SCALE;

  const targetPos: [number, number, number] = [
    part.position[0] * SCALE,
    part.position[1] * SCALE,
    part.position[2] * SCALE,
  ];

  const foldedOnSheetY = part.shape === "box" ? h / 2 : lerp(0.015, h / 2, foldT);
  const arcLift = Math.sin(assembleT * Math.PI) * 0.45;

  const pos: [number, number, number] = [
    lerp(sheetSlotPos[0], targetPos[0], assembleT),
    lerp(foldedOnSheetY, targetPos[1], assembleT) + arcLift,
    lerp(sheetSlotPos[2], targetPos[2], assembleT),
  ];

  const rot: [number, number, number] = [
    lerp(0, (part.rotation[0] * Math.PI) / 180, assembleT),
    lerp(0, (part.rotation[1] * Math.PI) / 180, assembleT),
    lerp(0, (part.rotation[2] * Math.PI) / 180, assembleT),
  ];

  const wedgeGeom = useMemo(
    () => (part.shape === "wedge" ? createWedgeGeometry(w, h, d) : null),
    [part.shape, w, h, d]
  );

  const bump = useMemo(
    () => (contourShading ? getPaperBumpTexture() : null),
    [contourShading]
  );

  const edgeColor = isSelected ? "#256f82" : "#0a0a0a";

  if (part.shape === "box") {
    return (
      <group position={pos} rotation={rot}>
        <FoldableBox
          part={part}
          foldT={foldT}
          edgeColor={edgeColor}
          contourShading={contourShading}
          onSelect={onSelect}
        />
      </group>
    );
  }

  const scaleY = lerp(0.04, 1.0, foldT);

  return (
    <mesh
      position={pos}
      rotation={rot}
      scale={[1, scaleY, 1]}
      castShadow
      receiveShadow
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {part.shape === "cone" && (
        <coneGeometry args={[w / 2, h, part.segments ?? 6]} />
      )}
      {part.shape === "frustum" && (
        <cylinderGeometry
          args={[
            (w / 2) * (part.topScale ?? 0.85),
            w / 2,
            h,
            part.segments ?? 8,
          ]}
        />
      )}
      {part.shape === "wedge" && wedgeGeom && (
        <primitive object={wedgeGeom} attach="geometry" />
      )}
      <meshStandardMaterial
        color={part.color}
        bumpMap={bump ?? undefined}
        bumpScale={contourShading ? 0.008 : 0}
        roughness={contourShading ? 0.92 : 0.85}
        metalness={0.02}
      />
      <Edges threshold={15} color={edgeColor} scale={1.003} />
    </mesh>
  );
}

function SceneItemGroup({
  item,
  isActive,
  foldProgress,
  partSheetSlots,
  selectedPartId,
  gizmoMode,
  contourShading,
  onSelectItem,
  onSelectPart,
  onTransformItem,
}: {
  item: SceneItem;
  isActive: boolean;
  foldProgress: number;
  partSheetSlots: Map<string, [number, number, number]>;
  selectedPartId: string | null;
  gizmoMode: GizmoMode;
  contourShading: boolean;
  onSelectItem: () => void;
  onSelectPart: (partId: string | null) => void;
  onTransformItem: (next: {
    position: [number, number, number];
    rotationY: number;
    scale: number;
  }) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const effectiveFold = isActive ? foldProgress : 1;
  const showGizmo = isActive && gizmoMode !== "off" && effectiveFold > 0.95;

  const content = (
    <group
      ref={groupRef}
      position={item.position}
      rotation={[0, item.rotationY, 0]}
      scale={[item.scale, item.scale, item.scale]}
    >
      {item.model.parts.map((part) => (
        <AnimatedPart
          key={`${item.id}-${part.id}`}
          part={part}
          sheetSlotPos={
            isActive ? partSheetSlots.get(part.id) ?? [0, 0.01, 0] : [0, 0.01, 0]
          }
          foldProgress={effectiveFold}
          isSelected={isActive && selectedPartId === part.id}
          contourShading={contourShading}
          onSelect={() => {
            if (!isActive) {
              onSelectItem();
              onSelectPart(null);
            } else {
              onSelectPart(selectedPartId === part.id ? null : part.id);
            }
          }}
        />
      ))}
    </group>
  );

  if (showGizmo) {
    return (
      <TransformControls
        mode={gizmoMode}
        size={0.75}
        onMouseUp={() => {
          const g = groupRef.current;
          if (!g) return;
          const uniformScale = Math.max(
            0.25,
            Math.min(3.5, (g.scale.x + g.scale.y + g.scale.z) / 3)
          );
          onTransformItem({
            position: [
              Math.round(g.position.x * 100) / 100,
              Math.max(0, Math.round(g.position.y * 100) / 100),
              Math.round(g.position.z * 100) / 100,
            ],
            rotationY: Math.round(g.rotation.y * 100) / 100,
            scale: Math.round(uniformScale * 100) / 100,
          });
        }}
      >
        {content}
      </TransformControls>
    );
  }

  return content;
}

export function Viewport3D({
  items,
  activeItemId,
  activeSheets,
  selectedPartId,
  onSelectItem,
  onSelectPart,
  onTransformItem,
  foldProgress,
  gizmoMode,
  shadingMode,
}: Viewport3DProps) {
  const contourShading = shadingMode === "contour";

  const { sheetPlanes, partSheetSlots } = useMemo(() => {
    const gap = 0.35;
    const sheetW = (activeSheets[0]?.widthMm ?? 210) * SCALE * 0.65;
    const sheetH = (activeSheets[0]?.heightMm ?? 297) * SCALE * 0.65;
    const totalW =
      activeSheets.length * sheetW + Math.max(0, activeSheets.length - 1) * gap;
    const startX = -totalW / 2 + sheetW / 2;

    const planes = activeSheets.map((s, idx) => ({
      pageNumber: s.pageNumber,
      x: startX + idx * (sheetW + gap),
      w: sheetW,
      h: sheetH,
    }));

    const slots = new Map<string, [number, number, number]>();
    activeSheets.forEach((sheet, idx) => {
      const plane = planes[idx];
      for (const item of sheet.items) {
        const nx = (item.xMm + item.placedWidthMm / 2) / sheet.widthMm - 0.5;
        const nz = (item.yMm + item.placedHeightMm / 2) / sheet.heightMm - 0.5;
        slots.set(item.part.partId, [
          plane.x + nx * plane.w,
          0.01,
          nz * plane.h,
        ]);
      }
    });

    return { sheetPlanes: planes, partSheetSlots: slots };
  }, [activeSheets]);

  const activeItem = items.find((i) => i.id === activeItemId) ?? items[0];

  const targetY = useMemo(() => {
    if (!activeItem || activeItem.model.parts.length === 0) return 0.7;
    const avgY =
      activeItem.model.parts.reduce((s, p) => s + p.position[1], 0) /
      activeItem.model.parts.length;
    return lerp(
      0.15,
      avgY * SCALE * activeItem.scale + activeItem.position[1],
      smoothstep(0.4, 1.0, foldProgress)
    );
  }, [activeItem, foldProgress]);

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      gl={{
        antialias: true,
        toneMapping: contourShading
          ? THREE.ACESFilmicToneMapping
          : THREE.NoToneMapping,
        toneMappingExposure: contourShading ? 1.05 : 1.0,
      }}
      camera={{ position: [4.6, 3.8, 5.6], fov: 36 }}
      onPointerMissed={() => onSelectPart(null)}
      className="h-full w-full"
    >
      {/* Casa Tropical–inspired multi-bounce studio lighting:
          cool sky hemisphere + warm floor bounce + crisp directional sun */}
      <hemisphereLight
        args={["#eef4f7", "#d8ccb8", contourShading ? 0.75 : 0.95]}
      />
      <directionalLight
        position={[5.5, 9.5, 6.5]}
        intensity={contourShading ? 1.35 : 0.9}
        color={contourShading ? "#fff1db" : "#ffffff"}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
      />
      <directionalLight
        position={[-5, 4, -4]}
        intensity={contourShading ? 0.42 : 0.25}
        color="#d7e8ef"
      />

      {/* Virtual Paper Sheets resting on the drafting mat */}
      {sheetPlanes.map((sp) => (
        <mesh
          key={sp.pageNumber}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[sp.x, -0.004, 0]}
          receiveShadow
        >
          <planeGeometry args={[sp.w, sp.h]} />
          <meshStandardMaterial color="#f5f3ee" roughness={0.95} />
          <Edges color="#c8c3ba" />
        </mesh>
      ))}

      {items.map((item) => (
        <SceneItemGroup
          key={item.id}
          item={item}
          isActive={item.id === activeItemId}
          foldProgress={foldProgress}
          partSheetSlots={partSheetSlots}
          selectedPartId={selectedPartId}
          gizmoMode={gizmoMode}
          contourShading={contourShading}
          onSelectItem={() => onSelectItem(item.id)}
          onSelectPart={onSelectPart}
          onTransformItem={(next) => onTransformItem(item.id, next)}
        />
      ))}

      <ContactShadows
        position={[0, 0.001, 0]}
        opacity={contourShading ? 0.38 : 0.26}
        scale={16}
        blur={1.8}
        far={6}
      />

      <OrbitControls
        makeDefault
        target={[
          activeItem ? activeItem.position[0] : 0,
          targetY,
          activeItem ? activeItem.position[2] : 0,
        ]}
        minDistance={1.6}
        maxDistance={18}
        maxPolarAngle={Math.PI / 2 - 0.04}
      />
    </Canvas>
  );
}
