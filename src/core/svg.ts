import type { DecalSpec, PapercraftModel } from "./schema";
import type { PackedSheet } from "./packer";
import type { Point2D } from "./unfolder";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtMm(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function pointsAttr(pts: Point2D[]): string {
  return pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
}

function renderDecalSvg(
  decal: DecalSpec,
  rect: { x: number; y: number; w: number; h: number }
): string {
  const cx = rect.x + decal.x * rect.w;
  const cy = rect.y + decal.y * rect.h;
  const dw = decal.w * rect.w;
  const dh = decal.h * rect.h;

  if (decal.type === "circle") {
    const r = Math.min(dw, dh) / 2;
    return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r.toFixed(2)}" fill="${esc(decal.color)}" />`;
  }
  if (decal.type === "oval") {
    return `<ellipse cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" rx="${(dw / 2).toFixed(2)}" ry="${(dh / 2).toFixed(2)}" fill="${esc(decal.color)}" />`;
  }
  if (decal.type === "line") {
    return `<line x1="${(cx - dw / 2).toFixed(2)}" y1="${cy.toFixed(2)}" x2="${(cx + dw / 2).toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${esc(decal.color)}" stroke-width="0.6" />`;
  }
  return `<rect x="${(cx - dw / 2).toFixed(2)}" y="${(cy - dh / 2).toFixed(2)}" width="${dw.toFixed(2)}" height="${dh.toFixed(2)}" fill="${esc(decal.color)}" />`;
}

/**
 * Renders a true 1:1 physical 50 mm calibration ruler (5 mm & 10 mm ticks)
 * so users can verify printer scaling and measure portions directly.
 */
function renderScaleBarSvg(x: number, y: number): string {
  const ticks: string[] = [];
  for (let mm = 0; mm <= 50; mm += 5) {
    const major = mm % 10 === 0;
    const th = major ? 2.8 : 1.6;
    ticks.push(
      `<line x1="${(x + mm).toFixed(2)}" y1="${y.toFixed(2)}" x2="${(x + mm).toFixed(2)}" y2="${(y - th).toFixed(2)}" stroke="#0a0a0a" stroke-width="${major ? "0.35" : "0.22"}" />`
    );
    if (major) {
      ticks.push(
        `<text x="${(x + mm).toFixed(2)}" y="${(y + 2.4).toFixed(2)}" text-anchor="middle" font-size="2.0" font-family="ui-monospace, monospace" fill="#55514c">${mm}</text>`
      );
    }
  }
  // Alternating 10mm blocks for instant visual reading
  const blocks = [0, 20, 40]
    .map(
      (mm) =>
        `<rect x="${(x + mm).toFixed(2)}" y="${(y - 1.0).toFixed(2)}" width="10" height="1.0" fill="#0a0a0a" />`
    )
    .join("");

  return `<g id="scale-bar">
    <text x="${(x - 2).toFixed(2)}" y="${(y - 0.3).toFixed(2)}" text-anchor="end" font-size="2.2" font-family="ui-monospace, monospace" fill="#55514c">1:1 SCALE (mm)</text>
    <rect x="${x.toFixed(2)}" y="${(y - 1.0).toFixed(2)}" width="50" height="1.0" fill="none" stroke="#0a0a0a" stroke-width="0.25" />
    ${blocks}
    ${ticks.join("")}
  </g>`;
}

/**
 * Generates a 1:1 physical-scale SVG with:
 * - Accurate 50mm calibration scale bar
 * - Length & breadth dimension callouts (mm) on every net and face portion
 * - Clean semantic layers for Cricut / Silhouette:
 *   #layer-artwork, #layer-score, #layer-cut
 */
export function renderSheetSvg(
  sheet: PackedSheet,
  model: PapercraftModel,
  highlightPartId?: string | null
): string {
  const { widthMm, heightMm, marginMm, pageNumber, items } = sheet;

  const artworkParts: string[] = [];
  const scoreParts: string[] = [];
  const cutParts: string[] = [];

  for (const placed of items) {
    const { part, xMm, yMm, rotated, scale } = placed;
    const isHighlighted = highlightPartId === part.partId;

    const transform = rotated
      ? `translate(${(xMm + placed.placedWidthMm).toFixed(2)}, ${yMm.toFixed(2)}) rotate(90) scale(${scale.toFixed(4)})`
      : `translate(${xMm.toFixed(2)}, ${yMm.toFixed(2)}) scale(${scale.toFixed(4)})`;

    const tabFills = part.tabs
      .map(
        (t) =>
          `<polygon points="${pointsAttr(t.polygon)}" fill="#ebe8e1" stroke="none" />`
      )
      .join("\n");

    const facesSvg = part.faces
      .map((f) => {
        const decals =
          f.rect && f.decals
            ? f.decals.map((d) => renderDecalSvg(d, f.rect!)).join("")
            : "";

        const glueZonesSvg = (f.glueZones ?? [])
          .map(
            (gz) =>
              `<rect x="${gz.x.toFixed(2)}" y="${gz.y.toFixed(2)}" width="${gz.w.toFixed(2)}" height="${gz.h.toFixed(2)}" fill="#ffffff" fill-opacity="0.3" stroke="#0a0a0a" stroke-opacity="0.65" stroke-width="0.3" stroke-dasharray="1.4,1.0" />` +
              `<text x="${(gz.x + gz.w / 2).toFixed(2)}" y="${(gz.y + gz.h / 2 + 1.0).toFixed(2)}" text-anchor="middle" font-size="2.6" font-family="ui-monospace, monospace" font-weight="700" fill="#0a0a0a" fill-opacity="0.82">${esc(gz.label)}</text>`
          )
          .join("");

        const cx =
          f.polygon.reduce((sum, p) => sum + p.x, 0) / f.polygon.length;
        const cy =
          f.polygon.reduce((sum, p) => sum + p.y, 0) / f.polygon.length;

        const labelSvg = f.label
          ? `<text x="${cx.toFixed(2)}" y="${(cy + 1.0).toFixed(2)}" text-anchor="middle" font-size="2.9" font-family="ui-monospace, monospace" font-weight="600" fill="#0a0a0a" fill-opacity="0.74">${esc(f.label)}</text>`
          : "";

        // Portion length x breadth callout (in mm) only on faces large enough to avoid overlapping labels/glue zones
        let dimSvg = "";
        if (f.rect && f.rect.w >= 18 && f.rect.h >= 16 && (!f.glueZones || f.glueZones.length === 0)) {
          const rw = f.rect.w * scale;
          const rh = f.rect.h * scale;
          const dimText = `${fmtMm(rw)}×${fmtMm(rh)}`;
          dimSvg = `<text x="${(f.rect.x + f.rect.w - 1.2).toFixed(2)}" y="${(f.rect.y + f.rect.h - 1.2).toFixed(2)}" text-anchor="end" font-size="1.9" font-family="ui-monospace, monospace" fill="#0a0a0a" fill-opacity="0.55">${esc(dimText)}</text>`;
        }

        return (
          `<polygon points="${pointsAttr(f.polygon)}" fill="${esc(f.fill)}" stroke="${isHighlighted ? "#256f82" : "none"}" stroke-width="${isHighlighted ? "0.95" : "0"}" />` +
          decals +
          glueZonesSvg +
          labelSvg +
          dimSvg
        );
      })
      .join("\n");

    // Compact part caption clamped to fit cleanly above this part's width without colliding with neighbors
    const dimTag = `${fmtMm(part.partWidthMm * scale)}×${fmtMm(part.partHeightMm * scale)}×${fmtMm(part.partDepthMm * scale)}mm`;
    const maxChars = Math.max(10, Math.floor((placed.placedWidthMm + 6) / 1.55));
    const fullLabel = `${part.partId} · ${part.partName}`;
    const shortLabel =
      fullLabel.length + dimTag.length + 3 <= maxChars
        ? fullLabel
        : fullLabel.length > Math.max(6, maxChars - dimTag.length - 4)
          ? `${fullLabel.slice(0, Math.max(5, maxChars - dimTag.length - 5))}…`
          : fullLabel;
    const captionSvg = `<text x="${xMm.toFixed(2)}" y="${(yMm - 2.4).toFixed(2)}" font-size="2.3" font-family="ui-monospace, monospace" fill="#0a0a0a" font-weight="600">${esc(shortLabel)} <tspan font-weight="400" fill="#55514c">(${esc(dimTag)})</tspan></text>`;

    // Outer net bounding-box length & breadth dimension ticks (mm)
    const bx1 = xMm;
    const by1 = yMm;
    const bx2 = xMm + placed.placedWidthMm;
    const by2 = yMm + placed.placedHeightMm;
    const netDimsSvg =
      `<g stroke="#256f82" stroke-opacity="0.55" stroke-width="0.22">` +
      // Bottom length bracket
      `<line x1="${bx1.toFixed(2)}" y1="${(by2 + 2.2).toFixed(2)}" x2="${bx2.toFixed(2)}" y2="${(by2 + 2.2).toFixed(2)}" />` +
      `<line x1="${bx1.toFixed(2)}" y1="${(by2 + 1.2).toFixed(2)}" x2="${bx1.toFixed(2)}" y2="${(by2 + 3.0).toFixed(2)}" />` +
      `<line x1="${bx2.toFixed(2)}" y1="${(by2 + 1.2).toFixed(2)}" x2="${bx2.toFixed(2)}" y2="${(by2 + 3.0).toFixed(2)}" />` +
      // Right breadth bracket
      `<line x1="${(bx2 + 2.2).toFixed(2)}" y1="${by1.toFixed(2)}" x2="${(bx2 + 2.2).toFixed(2)}" y2="${by2.toFixed(2)}" />` +
      `<line x1="${(bx2 + 1.2).toFixed(2)}" y1="${by1.toFixed(2)}" x2="${(bx2 + 3.0).toFixed(2)}" y2="${by1.toFixed(2)}" />` +
      `<line x1="${(bx2 + 1.2).toFixed(2)}" y1="${by2.toFixed(2)}" x2="${(bx2 + 3.0).toFixed(2)}" y2="${by2.toFixed(2)}" />` +
      `</g>` +
      `<text x="${((bx1 + bx2) / 2).toFixed(2)}" y="${(by2 + 4.4).toFixed(2)}" text-anchor="middle" font-size="2.1" font-family="ui-monospace, monospace" fill="#256f82">${fmtMm(placed.placedWidthMm)} mm</text>` +
      `<text x="${(bx2 + 4.2).toFixed(2)}" y="${((by1 + by2) / 2).toFixed(2)}" text-anchor="middle" font-size="2.1" font-family="ui-monospace, monospace" fill="#256f82" transform="rotate(-90 ${(bx2 + 4.2).toFixed(2)} ${((by1 + by2) / 2).toFixed(2)})">${fmtMm(placed.placedHeightMm)} mm</text>`;

    artworkParts.push(
      `<g data-part-id="${esc(part.partId)}">${captionSvg}${netDimsSvg}<g transform="${transform}">${tabFills}${facesSvg}</g></g>`
    );

    const tabFolds = part.tabs
      .map(
        (t) =>
          `<line x1="${t.foldEdge[0].x.toFixed(2)}" y1="${t.foldEdge[0].y.toFixed(2)}" x2="${t.foldEdge[1].x.toFixed(2)}" y2="${t.foldEdge[1].y.toFixed(2)}" stroke="#55514c" stroke-width="0.3" stroke-dasharray="1.8,1.2" />`
      )
      .join("\n");

    const faceFolds = part.foldLines
      .map(
        (l) =>
          `<line x1="${l.a.x.toFixed(2)}" y1="${l.a.y.toFixed(2)}" x2="${l.b.x.toFixed(2)}" y2="${l.b.y.toFixed(2)}" stroke="#0a0a0a" stroke-opacity="0.58" stroke-width="0.32" stroke-dasharray="2.2,1.4" />`
      )
      .join("\n");

    scoreParts.push(`<g transform="${transform}">${tabFolds}${faceFolds}</g>`);

    const tabCuts = part.tabs
      .flatMap((t) =>
        t.cutEdges.map(
          ([a, b]) =>
            `<line x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}" stroke="#0a0a0a" stroke-width="0.4" stroke-linecap="round" />`
        )
      )
      .join("\n");

    const faceCuts = part.cutLines
      .map(
        (l) =>
          `<line x1="${l.a.x.toFixed(2)}" y1="${l.a.y.toFixed(2)}" x2="${l.b.x.toFixed(2)}" y2="${l.b.y.toFixed(2)}" stroke="#0a0a0a" stroke-width="0.45" stroke-linecap="round" />`
      )
      .join("\n");

    cutParts.push(`<g transform="${transform}">${tabCuts}${faceCuts}</g>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${widthMm} ${heightMm}">
  <g id="layer-page">
    <rect x="0" y="0" width="${widthMm}" height="${heightMm}" fill="#f5f3ee" />
    <rect x="${marginMm - 2}" y="${marginMm - 2}" width="${widthMm - (marginMm - 2) * 2}" height="${heightMm - (marginMm - 2) * 2}" fill="none" stroke="#d3cec6" stroke-width="0.3" />
    <text x="${marginMm}" y="${marginMm + 4.2}" font-size="4.4" font-family="ui-sans-serif, system-ui, sans-serif" font-weight="700" fill="#0a0a0a">${esc(model.title)}</text>
    <text x="${widthMm - marginMm}" y="${marginMm + 4.2}" text-anchor="end" font-size="2.8" font-family="ui-monospace, monospace" fill="#55514c">ZHEZHI · SHEET ${pageNumber} · 1:1</text>
    <line x1="${marginMm}" y1="${marginMm + 7.2}" x2="${widthMm - marginMm}" y2="${marginMm + 7.2}" stroke="#c8c3ba" stroke-width="0.4" />

    <!-- Bottom Legend & 1:1 Physical Calibration Ruler -->
    <g transform="translate(${marginMm}, ${heightMm - marginMm + 4.2})">
      <line x1="0" y1="0" x2="7" y2="0" stroke="#0a0a0a" stroke-width="0.5" />
      <text x="9" y="0.9" font-size="2.4" font-family="ui-monospace, monospace" fill="#55514c">Cut</text>
      <line x1="20" y1="0" x2="27" y2="0" stroke="#0a0a0a" stroke-width="0.35" stroke-dasharray="2.2,1.4" />
      <text x="29" y="0.9" font-size="2.4" font-family="ui-monospace, monospace" fill="#55514c">Fold</text>
      <rect x="43" y="-1.5" width="5" height="2.8" fill="#ebe8e1" stroke="#0a0a0a" stroke-width="0.3" />
      <text x="50" y="0.9" font-size="2.4" font-family="ui-monospace, monospace" fill="#55514c">Tab</text>
      <rect x="61" y="-1.5" width="5" height="2.8" fill="#ffffff" stroke="#0a0a0a" stroke-width="0.3" stroke-dasharray="1.4,1.0" />
      <text x="68" y="0.9" font-size="2.4" font-family="ui-monospace, monospace" fill="#55514c">Glue</text>
    </g>
    ${renderScaleBarSvg(widthMm - marginMm - 50, heightMm - marginMm + 4.2)}
  </g>
  <g id="layer-artwork">
    ${artworkParts.join("\n")}
  </g>
  <g id="layer-score">
    ${scoreParts.join("\n")}
  </g>
  <g id="layer-cut">
    ${cutParts.join("\n")}
  </g>
</svg>`;
}
