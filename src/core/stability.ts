import type { PapercraftModel } from "./schema";

export interface ModelMetrics {
  heightCm: number;
  widthCm: number;
  depthCm: number;
  estimatedMinutes: number;
  standsOnItsOwn: boolean;
  stabilityNote: string;
}

export function analyzeModel(model: PapercraftModel): ModelMetrics {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  let totalWeight = 0;
  let comX = 0;
  let comZ = 0;

  // Approximate ground footprint from lowest parts
  let lowestY = Infinity;
  for (const p of model.parts) {
    const bottomY = p.position[1] - p.height / 2;
    if (bottomY < lowestY) lowestY = bottomY;
  }

  let footMinX = Infinity;
  let footMaxX = -Infinity;
  let footMinZ = Infinity;
  let footMaxZ = -Infinity;

  for (const p of model.parts) {
    const hw = p.width / 2;
    const hh = p.height / 2;
    const hd = p.depth / 2;

    minX = Math.min(minX, p.position[0] - hw);
    maxX = Math.max(maxX, p.position[0] + hw);
    minY = Math.min(minY, p.position[1] - hh);
    maxY = Math.max(maxY, p.position[1] + hh);
    minZ = Math.min(minZ, p.position[2] - hd);
    maxZ = Math.max(maxZ, p.position[2] + hd);

    // Surface-area proxy for paper weight
    const surfaceProxy =
      2 * (p.width * p.height + p.width * p.depth + p.height * p.depth);
    totalWeight += surfaceProxy;
    comX += p.position[0] * surfaceProxy;
    comZ += p.position[2] * surfaceProxy;

    if (p.position[1] - hh <= lowestY + 3) {
      footMinX = Math.min(footMinX, p.position[0] - hw);
      footMaxX = Math.max(footMaxX, p.position[0] + hw);
      footMinZ = Math.min(footMinZ, p.position[2] - hd);
      footMaxZ = Math.max(footMaxZ, p.position[2] + hd);
    }
  }

  if (totalWeight > 0) {
    comX /= totalWeight;
    comZ /= totalWeight;
  }

  const standsOnItsOwn =
    comX >= footMinX &&
    comX <= footMaxX &&
    comZ >= footMinZ &&
    comZ <= footMaxZ;

  const heightCm = Math.round(((maxY - minY) / 10) * 10) / 10;
  const widthCm = Math.round(((maxX - minX) / 10) * 10) / 10;
  const depthCm = Math.round(((maxZ - minZ) / 10) * 10) / 10;
  const estimatedMinutes = Math.max(15, model.parts.length * 6);

  return {
    heightCm,
    widthCm,
    depthCm,
    estimatedMinutes,
    standsOnItsOwn,
    stabilityNote: standsOnItsOwn
      ? "Stands up on its own"
      : "May tip forward/back — consider a coin weight inside the base",
  };
}
