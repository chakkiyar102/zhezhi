import type { DecalSpec, FaceName, PapercraftModel, PartSpec } from "./schema";

export interface Point2D {
  x: number;
  y: number;
}

export interface GlueZone {
  /** Local coordinates inside the face (mm) */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

export interface NetFace {
  name: FaceName;
  polygon: Point2D[];
  fill: string;
  /** Local axis-aligned rect for decal/glue-zone placement (for rectangular faces) */
  rect?: { x: number; y: number; w: number; h: number };
  decals?: DecalSpec[];
  glueZones?: GlueZone[];
  label?: string;
}

export interface NetTab {
  polygon: Point2D[];
  foldEdge: [Point2D, Point2D];
  cutEdges: Array<[Point2D, Point2D]>;
}

export interface NetLine {
  a: Point2D;
  b: Point2D;
  kind: "cut" | "mountain" | "valley";
}

export interface UnfoldedPart {
  partId: string;
  partName: string;
  shape: PartSpec["shape"];
  /** Original 3D part dimensions in mm */
  partWidthMm: number;
  partHeightMm: number;
  partDepthMm: number;
  /** Unfolded 2D net bounding box in mm */
  widthMm: number;
  heightMm: number;
  faces: NetFace[];
  tabs: NetTab[];
  foldLines: NetLine[];
  cutLines: NetLine[];
  attachNote?: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeTrapezoidTab(
  a: Point2D,
  b: Point2D,
  outNormal: Point2D,
  depth: number
): NetTab {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const bevel = Math.min(depth * 0.75, len * 0.25);

  const c: Point2D = {
    x: b.x - ux * bevel + outNormal.x * depth,
    y: b.y - uy * bevel + outNormal.y * depth,
  };
  const d: Point2D = {
    x: a.x + ux * bevel + outNormal.x * depth,
    y: a.y + uy * bevel + outNormal.y * depth,
  };

  return {
    polygon: [a, b, c, d],
    foldEdge: [a, b],
    cutEdges: [
      [b, c],
      [c, d],
      [d, a],
    ],
  };
}

function rectPoly(x: number, y: number, w: number, h: number): Point2D[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

function normalizeUnfolded(
  part: PartSpec,
  faces: NetFace[],
  tabs: NetTab[],
  foldLines: NetLine[],
  cutLines: NetLine[]
): UnfoldedPart {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const visit = (p: Point2D) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (const f of faces) f.polygon.forEach(visit);
  for (const t of tabs) t.polygon.forEach(visit);

  const ox = -minX;
  const oy = -minY;
  const shift = (p: Point2D): Point2D => ({ x: p.x + ox, y: p.y + oy });

  return {
    partId: part.id,
    partName: part.name,
    shape: part.shape,
    partWidthMm: part.width,
    partHeightMm: part.height,
    partDepthMm: part.depth,
    widthMm: maxX - minX,
    heightMm: maxY - minY,
    faces: faces.map((f) => ({
      ...f,
      polygon: f.polygon.map(shift),
      rect: f.rect
        ? { x: f.rect.x + ox, y: f.rect.y + oy, w: f.rect.w, h: f.rect.h }
        : undefined,
      glueZones: f.glueZones?.map((gz) => ({
        ...gz,
        x: gz.x + ox,
        y: gz.y + oy,
      })),
    })),
    tabs: tabs.map((t) => ({
      polygon: t.polygon.map(shift),
      foldEdge: [shift(t.foldEdge[0]), shift(t.foldEdge[1])],
      cutEdges: t.cutEdges.map(([p1, p2]) => [shift(p1), shift(p2)]),
    })),
    foldLines: foldLines.map((l) => ({
      ...l,
      a: shift(l.a),
      b: shift(l.b),
    })),
    cutLines: cutLines.map((l) => ({
      ...l,
      a: shift(l.a),
      b: shift(l.b),
    })),
    attachNote: part.attachTo ? `glue to ${part.attachTo.partId}` : undefined,
  };
}

/**
 * Projects a child part's 3D footprint onto a rectangular face of a parent box.
 */
function projectGlueZone(
  parent: PartSpec,
  child: PartSpec,
  face: FaceName,
  faceRect: { x: number; y: number; w: number; h: number }
): GlueZone | null {
  const dx = child.position[0] - parent.position[0];
  const dy = child.position[1] - parent.position[1];
  const dz = child.position[2] - parent.position[2];

  let localU = 0; // offset from face center horizontally
  let localV = 0; // offset from face center vertically (downward in SVG)
  let gw = child.width;
  let gh = child.depth;

  if (face === "top") {
    localU = dx;
    localV = dz;
    gw = child.width;
    gh = child.depth;
  } else if (face === "bottom") {
    localU = dx;
    localV = -dz;
    gw = child.width;
    gh = child.depth;
  } else if (face === "front") {
    localU = dx;
    localV = -dy;
    gw = child.width;
    gh = child.height;
  } else if (face === "back") {
    localU = -dx;
    localV = -dy;
    gw = child.width;
    gh = child.height;
  } else if (face === "right") {
    localU = -dz;
    localV = -dy;
    gw = child.depth;
    gh = child.height;
  } else if (face === "left") {
    localU = dz;
    localV = -dy;
    gw = child.depth;
    gh = child.height;
  } else {
    return null;
  }

  // Clamp footprint inside face rect with 1mm inset
  const cx = faceRect.x + faceRect.w / 2 + localU;
  const cy = faceRect.y + faceRect.h / 2 + localV;
  const x1 = clamp(cx - gw / 2, faceRect.x + 1, faceRect.x + faceRect.w - 3);
  const y1 = clamp(cy - gh / 2, faceRect.y + 1, faceRect.y + faceRect.h - 3);
  const x2 = clamp(cx + gw / 2, x1 + 2, faceRect.x + faceRect.w - 1);
  const y2 = clamp(cy + gh / 2, y1 + 2, faceRect.y + faceRect.h - 1);

  return {
    x: x1,
    y: y1,
    w: x2 - x1,
    h: y2 - y1,
    label: child.id,
  };
}

function unfoldBox(
  part: PartSpec,
  childPartsByFace: Record<string, PartSpec[]>
): UnfoldedPart {
  const { width: w, height: h, depth: d } = part;
  const tabDepth = clamp(Math.min(w, h, d) * 0.25, 4, 7);

  const faceColor = (name: FaceName) => part.faceColors?.[name] ?? part.color;
  const faceDecals = (name: FaceName) =>
    part.decals?.filter((dc) => dc.face === name);

  const topRect = { x: d, y: 0, w, h: d };
  const leftRect = { x: 0, y: d, w: d, h };
  const frontRect = { x: d, y: d, w, h };
  const rightRect = { x: d + w, y: d, w: d, h };
  const backRect = { x: d + w + d, y: d, w, h };
  const bottomRect = { x: d, y: d + h, w, h: d };

  const defs: Array<{ name: FaceName; r: typeof topRect }> = [
    { name: "top", r: topRect },
    { name: "left", r: leftRect },
    { name: "front", r: frontRect },
    { name: "right", r: rightRect },
    { name: "back", r: backRect },
    { name: "bottom", r: bottomRect },
  ];

  const faces: NetFace[] = defs.map(({ name, r }) => {
    const kids = childPartsByFace[name] ?? [];
    const glueZones = kids
      .map((child) => projectGlueZone(part, child, name, r))
      .filter((z): z is GlueZone => z !== null);

    let label: string | undefined;
    if (name === "front" && glueZones.length === 0) {
      label = part.id;
    } else if (
      part.attachTo &&
      name === "bottom" &&
      part.attachTo.face === "top" &&
      glueZones.length === 0
    ) {
      label = `glue to ${part.attachTo.partId}`;
    }

    return {
      name,
      polygon: rectPoly(r.x, r.y, r.w, r.h),
      fill: faceColor(name),
      rect: r,
      decals: faceDecals(name),
      glueZones: glueZones.length > 0 ? glueZones : undefined,
      label,
    };
  });

  const foldLines: NetLine[] = [
    { a: { x: d, y: d }, b: { x: d + w, y: d }, kind: "mountain" },
    { a: { x: d, y: d + h }, b: { x: d + w, y: d + h }, kind: "mountain" },
    { a: { x: d, y: d }, b: { x: d, y: d + h }, kind: "mountain" },
    { a: { x: d + w, y: d }, b: { x: d + w, y: d + h }, kind: "mountain" },
    {
      a: { x: d + w + d, y: d },
      b: { x: d + w + d, y: d + h },
      kind: "mountain",
    },
  ];

  const tabs: NetTab[] = [
    makeTrapezoidTab({ x: d, y: d }, { x: d, y: 0 }, { x: -1, y: 0 }, tabDepth),
    makeTrapezoidTab(
      { x: d, y: 0 },
      { x: d + w, y: 0 },
      { x: 0, y: -1 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: d + w, y: 0 },
      { x: d + w, y: d },
      { x: 1, y: 0 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: d, y: d + h + d },
      { x: d, y: d + h },
      { x: -1, y: 0 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: d + w, y: d + h + d },
      { x: d, y: d + h + d },
      { x: 0, y: 1 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: d + w, y: d + h },
      { x: d + w, y: d + h + d },
      { x: 1, y: 0 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: d + w + d + w, y: d },
      { x: d + w + d + w, y: d + h },
      { x: 1, y: 0 },
      tabDepth
    ),
  ];

  const cutLines: NetLine[] = [
    { a: { x: 0, y: d }, b: { x: d, y: d }, kind: "cut" },
    { a: { x: 0, y: d }, b: { x: 0, y: d + h }, kind: "cut" },
    { a: { x: 0, y: d + h }, b: { x: d, y: d + h }, kind: "cut" },
    { a: { x: d + w, y: d }, b: { x: d + w + d, y: d }, kind: "cut" },
    { a: { x: d + w, y: d + h }, b: { x: d + w + d, y: d + h }, kind: "cut" },
    { a: { x: d + w + d, y: d }, b: { x: d + w + d + w, y: d }, kind: "cut" },
    {
      a: { x: d + w + d, y: d + h },
      b: { x: d + w + d + w, y: d + h },
      kind: "cut",
    },
  ];

  return normalizeUnfolded(part, faces, tabs, foldLines, cutLines);
}

/**
 * Right-angled triangular prism (wedge):
 * Base (w x d), vertical back wall (w x h), sloped front/top hypotenuse (w x hyp),
 * and two right-triangle side caps (left & right).
 */
function unfoldWedge(part: PartSpec): UnfoldedPart {
  const { width: w, height: h, depth: d } = part;
  const hyp = Math.hypot(h, d);
  const tabDepth = clamp(Math.min(w, h, d) * 0.25, 3.5, 6.5);

  const faceColor = (name: FaceName) => part.faceColors?.[name] ?? part.color;

  // Layout vertically:
  //   [back: w x h]        (y = 0..h)
  //   [left tri] [bottom: w x d] [right tri]   (y = h..h+d)
  //   [slope: w x hyp]     (y = h+d..h+d+hyp)
  const backRect = { x: h, y: 0, w, h };
  const bottomRect = { x: h, y: h, w, h: d };
  const slopeRect = { x: h, y: h + d, w, h: hyp };

  // Left triangle attached to bottom's left edge (x = h, y = h..h+d)
  // Right angle at (h, h), apex at (0, h), hypotenuse to (h, h+d)
  const leftTri: Point2D[] = [
    { x: h, y: h },
    { x: h, y: h + d },
    { x: 0, y: h },
  ];

  // Right triangle attached to bottom's right edge (x = h+w, y = h..h+d)
  const rightTri: Point2D[] = [
    { x: h + w, y: h },
    { x: h + w + h, y: h },
    { x: h + w, y: h + d },
  ];

  const faces: NetFace[] = [
    {
      name: "back",
      polygon: rectPoly(backRect.x, backRect.y, backRect.w, backRect.h),
      fill: faceColor("back"),
      rect: backRect,
      label: part.id,
    },
    {
      name: "bottom",
      polygon: rectPoly(bottomRect.x, bottomRect.y, bottomRect.w, bottomRect.h),
      fill: faceColor("bottom"),
      rect: bottomRect,
    },
    {
      name: "slope",
      polygon: rectPoly(slopeRect.x, slopeRect.y, slopeRect.w, slopeRect.h),
      fill: faceColor("slope"),
      rect: slopeRect,
    },
    {
      name: "left",
      polygon: leftTri,
      fill: faceColor("left"),
    },
    {
      name: "right",
      polygon: rightTri,
      fill: faceColor("right"),
    },
  ];

  const foldLines: NetLine[] = [
    // back-bottom
    { a: { x: h, y: h }, b: { x: h + w, y: h }, kind: "mountain" },
    // bottom-slope
    { a: { x: h, y: h + d }, b: { x: h + w, y: h + d }, kind: "mountain" },
    // left-bottom
    { a: { x: h, y: h }, b: { x: h, y: h + d }, kind: "mountain" },
    // right-bottom
    { a: { x: h + w, y: h }, b: { x: h + w, y: h + d }, kind: "mountain" },
  ];

  const tabs: NetTab[] = [
    // Back left, top, right
    makeTrapezoidTab({ x: h, y: h }, { x: h, y: 0 }, { x: -1, y: 0 }, tabDepth),
    makeTrapezoidTab(
      { x: h, y: 0 },
      { x: h + w, y: 0 },
      { x: 0, y: -1 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: h + w, y: 0 },
      { x: h + w, y: h },
      { x: 1, y: 0 },
      tabDepth
    ),
    // Slope left & right (glue to triangle hypotenuses)
    makeTrapezoidTab(
      { x: h, y: h + d + hyp },
      { x: h, y: h + d },
      { x: -1, y: 0 },
      tabDepth
    ),
    makeTrapezoidTab(
      { x: h + w, y: h + d },
      { x: h + w, y: h + d + hyp },
      { x: 1, y: 0 },
      tabDepth
    ),
  ];

  const cutLines: NetLine[] = [
    // Left triangle free edges
    { a: { x: 0, y: h }, b: { x: h, y: h }, kind: "cut" },
    { a: { x: 0, y: h }, b: { x: h, y: h + d }, kind: "cut" },
    // Right triangle free edges
    { a: { x: h + w, y: h }, b: { x: h + w + h, y: h }, kind: "cut" },
    { a: { x: h + w + h, y: h }, b: { x: h + w, y: h + d }, kind: "cut" },
    // Slope bottom edge
    {
      a: { x: h, y: h + d + hyp },
      b: { x: h + w, y: h + d + hyp },
      kind: "cut",
    },
  ];

  return normalizeUnfolded(part, faces, tabs, foldLines, cutLines);
}

function unfoldCone(part: PartSpec): UnfoldedPart {
  const segs = part.segments ?? 6;
  const r = part.width / 2;
  const slant = Math.hypot(r, part.height);
  const chord = 2 * r * Math.sin(Math.PI / segs);
  const faceAngle = 2 * Math.asin(clamp(chord / (2 * slant), -1, 1));
  const tabDepth = clamp(slant * 0.2, 4, 6.5);

  const faces: NetFace[] = [];
  const foldLines: NetLine[] = [];
  const cutLines: NetLine[] = [];
  const tabs: NetTab[] = [];

  const apex: Point2D = { x: 0, y: 0 };
  const pts: Point2D[] = [];

  for (let i = 0; i <= segs; i++) {
    const ang = -((segs * faceAngle) / 2) + i * faceAngle;
    pts.push({
      x: Math.sin(ang) * slant,
      y: Math.cos(ang) * slant,
    });
  }

  for (let i = 0; i < segs; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    faces.push({
      name: "side",
      polygon: [apex, p1, p2],
      fill: part.color,
      label: i === Math.floor(segs / 2) ? part.id : undefined,
    });

    if (i > 0) {
      foldLines.push({ a: apex, b: p1, kind: "mountain" });
    }
    const edgeDx = p2.x - p1.x;
    const edgeDy = p2.y - p1.y;
    const edgeLen = Math.hypot(edgeDx, edgeDy) || 1;
    let nx = edgeDy / edgeLen;
    let ny = -edgeDx / edgeLen;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    if (nx * midX + ny * midY < 0) {
      nx = -nx;
      ny = -ny;
    }
    tabs.push(makeTrapezoidTab(p1, p2, { x: nx, y: ny }, tabDepth * 0.8));
  }

  cutLines.push({ a: apex, b: pts[0], kind: "cut" });

  const last = pts[segs];
  const dx = last.x - apex.x;
  const dy = last.y - apex.y;
  const len = Math.hypot(dx, dy) || 1;
  let nx = dy / len;
  let ny = -dx / len;
  const prev = pts[segs - 1];
  if (nx * (prev.x - last.x) + ny * (prev.y - last.y) > 0) {
    nx = -nx;
    ny = -ny;
  }
  tabs.push(makeTrapezoidTab(apex, last, { x: nx, y: ny }, tabDepth));

  return normalizeUnfolded(part, faces, tabs, foldLines, cutLines);
}

function unfoldFrustum(part: PartSpec): UnfoldedPart {
  const segs = part.segments ?? 8;
  const rBot = part.width / 2;
  const topScale = part.topScale ?? 0.85;
  const rTop = rBot * topScale;
  const tabDepth = clamp(Math.min(part.height, rBot) * 0.22, 4, 6.5);

  const faces: NetFace[] = [];
  const foldLines: NetLine[] = [];
  const cutLines: NetLine[] = [];
  const tabs: NetTab[] = [];

  if (Math.abs(rBot - rTop) < 0.25) {
    const chord = 2 * rBot * Math.sin(Math.PI / segs);
    const h = part.height;

    for (let i = 0; i < segs; i++) {
      const x = i * chord;
      faces.push({
        name: "side",
        polygon: rectPoly(x, 0, chord, h),
        fill: part.color,
        rect: { x, y: 0, w: chord, h },
        label: i === 0 ? part.id : undefined,
      });
      if (i > 0) {
        foldLines.push({
          a: { x, y: 0 },
          b: { x, y: h },
          kind: "mountain",
        });
      }
      tabs.push(
        makeTrapezoidTab(
          { x, y: 0 },
          { x: x + chord, y: 0 },
          { x: 0, y: -1 },
          tabDepth * 0.8
        )
      );
      tabs.push(
        makeTrapezoidTab(
          { x: x + chord, y: h },
          { x, y: h },
          { x: 0, y: 1 },
          tabDepth * 0.8
        )
      );
    }

    cutLines.push({ a: { x: 0, y: 0 }, b: { x: 0, y: h }, kind: "cut" });
    tabs.push(
      makeTrapezoidTab(
        { x: segs * chord, y: 0 },
        { x: segs * chord, y: h },
        { x: 1, y: 0 },
        tabDepth
      )
    );

    return normalizeUnfolded(part, faces, tabs, foldLines, cutLines);
  }

  const rLarge = Math.max(rBot, rTop);
  const rSmall = Math.min(rBot, rTop);
  const slant = Math.hypot(rLarge - rSmall, part.height);
  const Llarge = (slant * rLarge) / (rLarge - rSmall);
  const Lsmall = Llarge - slant;
  const chordLarge = 2 * rLarge * Math.sin(Math.PI / segs);
  const faceAngle = 2 * Math.asin(clamp(chordLarge / (2 * Llarge), -1, 1));

  const innerPts: Point2D[] = [];
  const outerPts: Point2D[] = [];

  for (let i = 0; i <= segs; i++) {
    const ang = -((segs * faceAngle) / 2) + i * faceAngle;
    innerPts.push({ x: Math.sin(ang) * Lsmall, y: Math.cos(ang) * Lsmall });
    outerPts.push({ x: Math.sin(ang) * Llarge, y: Math.cos(ang) * Llarge });
  }

  for (let i = 0; i < segs; i++) {
    const i1 = innerPts[i];
    const i2 = innerPts[i + 1];
    const o1 = outerPts[i];
    const o2 = outerPts[i + 1];

    faces.push({
      name: "side",
      polygon: [i1, i2, o2, o1],
      fill: part.color,
      label: i === Math.floor(segs / 2) ? part.id : undefined,
    });

    if (i > 0) {
      foldLines.push({ a: i1, b: o1, kind: "mountain" });
    }

    const odx = o2.x - o1.x;
    const ody = o2.y - o1.y;
    const olen = Math.hypot(odx, ody) || 1;
    let onx = ody / olen;
    let ony = -odx / olen;
    if (onx * (o1.x + o2.x) + ony * (o1.y + o2.y) < 0) {
      onx = -onx;
      ony = -ony;
    }
    tabs.push(makeTrapezoidTab(o1, o2, { x: onx, y: ony }, tabDepth * 0.75));
    cutLines.push({ a: i1, b: i2, kind: "cut" });
  }

  cutLines.push({ a: innerPts[0], b: outerPts[0], kind: "cut" });

  const iLast = innerPts[segs];
  const oLast = outerPts[segs];
  const sdx = oLast.x - iLast.x;
  const sdy = oLast.y - iLast.y;
  const slen = Math.hypot(sdx, sdy) || 1;
  let snx = sdy / slen;
  let sny = -sdx / slen;
  const oPrev = outerPts[segs - 1];
  if (snx * (oPrev.x - oLast.x) + sny * (oPrev.y - oLast.y) > 0) {
    snx = -snx;
    sny = -sny;
  }
  tabs.push(makeTrapezoidTab(iLast, oLast, { x: snx, y: sny }, tabDepth));

  return normalizeUnfolded(part, faces, tabs, foldLines, cutLines);
}

export function unfoldModel(model: PapercraftModel): UnfoldedPart[] {
  const childPartsByParent: Record<string, Record<string, PartSpec[]>> = {};
  for (const p of model.parts) {
    if (p.attachTo) {
      const parentMap = (childPartsByParent[p.attachTo.partId] ??= {});
      const list = (parentMap[p.attachTo.face] ??= []);
      list.push(p);
    }
  }

  return model.parts.map((part) => {
    if (part.shape === "box") {
      return unfoldBox(part, childPartsByParent[part.id] ?? {});
    }
    if (part.shape === "wedge") {
      return unfoldWedge(part);
    }
    if (part.shape === "cone") {
      return unfoldCone(part);
    }
    return unfoldFrustum(part);
  });
}
