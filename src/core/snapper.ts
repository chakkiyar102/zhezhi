import type { PapercraftModel, PartSpec } from "./schema";

/**
 * Computes the world-space AABB half-extents [ex, ey, ez] of a part
 * after applying its Euler XYZ rotation [rx, ry, rz] (in degrees).
 * This ensures rotated parts (like angled tusks, trunks, or ears) snap
 * cleanly instead of floating based on unrotated dimensions.
 */
function computeRotatedHalfExtents(part: PartSpec): [number, number, number] {
  const [rxDeg, ryDeg, rzDeg] = part.rotation;
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const rz = (rzDeg * Math.PI) / 180;

  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  // Standard Three.js Euler XYZ rotation matrix R = Rx * Ry * Rz
  const m00 = cy * cz;
  const m01 = -cy * sz;
  const m02 = sy;

  const m10 = sx * sy * cz + cx * sz;
  const m11 = -sx * sy * sz + cx * cz;
  const m12 = -sx * cy;

  const m20 = -cx * sy * cz + sx * sz;
  const m21 = cx * sy * sz + sx * cz;
  const m22 = cx * cy;

  const hx = part.width / 2;
  const hy = part.height / 2;
  const hz = part.depth / 2;

  return [
    Math.abs(m00) * hx + Math.abs(m01) * hy + Math.abs(m02) * hz,
    Math.abs(m10) * hx + Math.abs(m11) * hy + Math.abs(m12) * hz,
    Math.abs(m20) * hx + Math.abs(m21) * hy + Math.abs(m22) * hz,
  ];
}

function isRotated(part: PartSpec): boolean {
  return (
    Math.abs(part.rotation[0]) > 2 ||
    Math.abs(part.rotation[1]) > 2 ||
    Math.abs(part.rotation[2]) > 2
  );
}

/**
 * Deterministic hierarchical geometry post-processor:
 * 1. Walks parts in topological (parent-before-child) BFS order so multi-segment
 *    chains (Body -> Head -> Trunk -> Tusks) move together without tearing apart.
 * 2. Uses true rotated world-space AABB half-extents so angled cones/frustums
 *    seat snugly against their parent face (with a small socket inset when angled).
 * 3. Grounds the lowest point of the entire model cleanly to Y = 0.
 */
export function snapModelGeometry(model: PapercraftModel): PapercraftModel {
  const parts: PartSpec[] = model.parts.map((p) => ({
    ...p,
    position: [...p.position] as [number, number, number],
    rotation: [...p.rotation] as [number, number, number],
  }));

  const byId = new Map<string, PartSpec>();
  const childrenOf = new Map<string, PartSpec[]>();
  for (const p of parts) {
    byId.set(p.id, p);
    childrenOf.set(p.id, []);
  }

  const roots: PartSpec[] = [];
  for (const p of parts) {
    const parentId = p.attachTo?.partId;
    if (parentId && parentId !== p.id && byId.has(parentId)) {
      childrenOf.get(parentId)!.push(p);
    } else {
      roots.push(p);
    }
  }

  // Helper: shift a part and its entire descendant subtree rigidly
  const shiftSubtree = (
    rootPart: PartSpec,
    dx: number,
    dy: number,
    dz: number,
    visited = new Set<string>()
  ) => {
    if (visited.has(rootPart.id)) return;
    visited.add(rootPart.id);
    rootPart.position[0] += dx;
    rootPart.position[1] += dy;
    rootPart.position[2] += dz;
    for (const kid of childrenOf.get(rootPart.id) ?? []) {
      shiftSubtree(kid, dx, dy, dz, visited);
    }
  };

  // BFS topological traversal from root parts
  const queue: PartSpec[] = [...roots];
  const processed = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (processed.has(current.id)) continue;
    processed.add(current.id);

    const parentId = current.attachTo?.partId;
    const parent = parentId ? byId.get(parentId) : undefined;

    if (parent && current.attachTo) {
      const [px, py, pz] = parent.position;
      const [cx, cy, cz] = current.position;
      const [pex, pey, pez] = computeRotatedHalfExtents(parent);
      const [cex, cey, cez] = computeRotatedHalfExtents(current);
      const face = current.attachTo.face;

      // Angled/tapered parts (tusks, ears, tilted trunks) need a slight socket overlap
      // so their corner/base seats inside the parent face instead of floating at a tangent
      const angled =
        isRotated(current) ||
        current.shape === "cone" ||
        current.shape === "frustum";
      const inset = angled ? Math.min(3.5, Math.min(cex, cey, cez) * 0.25) : 0;

      const clampX = (x: number) =>
        Math.max(px - pex * 0.95, Math.min(px + pex * 0.95, x));
      const clampY = (y: number) =>
        Math.max(py - pey * 0.95, Math.min(py + pey * 0.95, y));
      const clampZ = (z: number) =>
        Math.max(pz - pez * 0.95, Math.min(pz + pez * 0.95, z));

      let nx = cx;
      let ny = cy;
      let nz = cz;

      if (face === "top") {
        ny = py + pey + cey - inset;
        nx = clampX(cx);
        nz = clampZ(cz);
      } else if (face === "bottom") {
        ny = py - pey - cey + inset;
        nx = clampX(cx);
        nz = clampZ(cz);
      } else if (face === "front") {
        nz = pz + pez + cez - inset;
        nx = clampX(cx);
        ny = clampY(cy);
      } else if (face === "back") {
        nz = pz - pez - cez + inset;
        nx = clampX(cx);
        ny = clampY(cy);
      } else if (face === "right") {
        nx = px + pex + cex - inset;
        ny = clampY(cy);
        nz = clampZ(cz);
      } else if (face === "left") {
        nx = px - pex - cex + inset;
        ny = clampY(cy);
        nz = clampZ(cz);
      } else if (face === "side" || face === "slope") {
        // Snap radially along dominant horizontal vector from parent center
        const vx = cx - px;
        const vz = cz - pz;
        if (Math.abs(vx) >= Math.abs(vz)) {
          const sign = vx >= 0 ? 1 : -1;
          nx = px + sign * (pex + cex - inset);
          ny = clampY(cy);
          nz = clampZ(cz);
        } else {
          const sign = vz >= 0 ? 1 : -1;
          nz = pz + sign * (pez + cez - inset);
          nx = clampX(cx);
          ny = clampY(cy);
        }
      }

      const dx = nx - cx;
      const dy = ny - cy;
      const dz = nz - cz;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01 || Math.abs(dz) > 0.01) {
        shiftSubtree(current, dx, dy, dz);
      }
    }

    for (const kid of childrenOf.get(current.id) ?? []) {
      queue.push(kid);
    }
  }

  // Ground lowest rotated point to Y = 0
  let minY = Infinity;
  for (const p of parts) {
    const [, ey] = computeRotatedHalfExtents(p);
    const bottom = p.position[1] - ey;
    if (bottom < minY) minY = bottom;
  }
  if (Number.isFinite(minY) && Math.abs(minY) > 0.01) {
    for (const p of parts) {
      p.position[1] = Math.round((p.position[1] - minY) * 10) / 10;
    }
  }

  return {
    ...model,
    parts,
  };
}
