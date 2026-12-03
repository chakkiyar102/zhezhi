"use client";

import * as THREE from "three";
import type { PapercraftModel, PartSpec } from "@/core/schema";

const SCALE = 0.025;

function makeWedgeGeometry(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, -h / 2);
  shape.lineTo(d / 2, -h / 2);
  shape.lineTo(-d / 2, h / 2);
  shape.closePath();
  const geom = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geom.translate(0, 0, -w / 2);
  geom.rotateY(Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

function buildPartGroup(
  part: PartSpec,
  mode: "full" | "ghost" | "highlight"
): THREE.Group {
  const g = new THREE.Group();
  const w = part.width * SCALE;
  const h = part.height * SCALE;
  const d = part.depth * SCALE;

  let geom: THREE.BufferGeometry;
  if (part.shape === "cone") {
    geom = new THREE.ConeGeometry(w / 2, h, part.segments ?? 6);
  } else if (part.shape === "frustum") {
    geom = new THREE.CylinderGeometry(
      (w / 2) * (part.topScale ?? 0.85),
      w / 2,
      h,
      part.segments ?? 8
    );
  } else if (part.shape === "wedge") {
    geom = makeWedgeGeometry(w, h, d);
  } else {
    geom = new THREE.BoxGeometry(w, h, d);
  }

  const mat = new THREE.MeshStandardMaterial({
    color: mode === "ghost" ? "#e9e2d3" : part.color,
    roughness: 0.88,
    metalness: 0.02,
    transparent: mode === "ghost",
    opacity: mode === "ghost" ? 0.82 : 1,
  });

  const mesh = new THREE.Mesh(geom, mat);
  g.add(mesh);

  const edges = new THREE.EdgesGeometry(geom, 15);
  const lineMat = new THREE.LineBasicMaterial({
    color: mode === "highlight" ? "#256f82" : mode === "ghost" ? "#93908a" : "#0a0a0a",
  });
  g.add(new THREE.LineSegments(edges, lineMat));

  g.position.set(
    part.position[0] * SCALE,
    part.position[1] * SCALE,
    part.position[2] * SCALE
  );
  g.rotation.set(
    (part.rotation[0] * Math.PI) / 180,
    (part.rotation[1] * Math.PI) / 180,
    (part.rotation[2] * Math.PI) / 180
  );

  return g;
}

/**
 * Renders offscreen isometric 3D snapshots of the model:
 * - If `upToIndex` is undefined, renders the full assembled model.
 * - If `upToIndex` is provided, renders parts 0..upToIndex-1 in muted paper tone
 *   and highlights part `upToIndex` in full color (for step-by-step manuals).
 */
export function renderModelSnapshot(
  model: PapercraftModel,
  options: { width?: number; height?: number; upToIndex?: number } = {}
): string {
  const width = options.width ?? 640;
  const height = options.height ?? 480;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(1);
  renderer.setClearColor("#f5f3ee", 1);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.95));
  const dir1 = new THREE.DirectionalLight(0xffffff, 1.0);
  dir1.position.set(5, 9, 6);
  scene.add(dir1);
  const dir2 = new THREE.DirectionalLight(0xffffff, 0.35);
  dir2.position.set(-5, 4, -5);
  scene.add(dir2);

  const root = new THREE.Group();
  const limit =
    options.upToIndex !== undefined
      ? Math.min(options.upToIndex, model.parts.length - 1)
      : model.parts.length - 1;

  for (let i = 0; i <= limit; i++) {
    const part = model.parts[i];
    const mode =
      options.upToIndex === undefined
        ? "full"
        : i === options.upToIndex
          ? "highlight"
          : "ghost";
    root.add(buildPartGroup(part, mode));
  }
  scene.add(root);

  // Frame camera tightly around the FULL model bounding box so step panels stay aligned
  const fullBox = new THREE.Box3();
  for (const p of model.parts) {
    const hw = (p.width * SCALE) / 2;
    const hh = (p.height * SCALE) / 2;
    const hd = (p.depth * SCALE) / 2;
    fullBox.expandByPoint(
      new THREE.Vector3(
        p.position[0] * SCALE - hw,
        p.position[1] * SCALE - hh,
        p.position[2] * SCALE - hd
      )
    );
    fullBox.expandByPoint(
      new THREE.Vector3(
        p.position[0] * SCALE + hw,
        p.position[1] * SCALE + hh,
        p.position[2] * SCALE + hd
      )
    );
  }

  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  fullBox.getCenter(center);
  fullBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 1);

  const aspect = width / height;
  const frustum = maxDim * 1.55;
  const camera = new THREE.OrthographicCamera(
    (-frustum * aspect) / 2,
    (frustum * aspect) / 2,
    frustum / 2,
    -frustum / 2,
    0.1,
    50
  );
  camera.position.set(
    center.x + maxDim * 2.2,
    center.y + maxDim * 1.6,
    center.z + maxDim * 2.4
  );
  camera.lookAt(center);

  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL("image/png");
  renderer.dispose();
  return dataUrl;
}
