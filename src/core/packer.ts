import { PAPER_SIZES, type PaperSizeKey } from "./schema";
import type { UnfoldedPart } from "./unfolder";

export interface PlacedPart {
  part: UnfoldedPart;
  xMm: number;
  yMm: number;
  rotated: boolean;
  scale: number;
  placedWidthMm: number;
  placedHeightMm: number;
}

export interface PackedSheet {
  pageNumber: number;
  paperSize: PaperSizeKey;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  items: PlacedPart[];
}

const GAP_MM = 15;
const HEADER_MM = 17;

/**
 * Simple shelf bin-packer with 90-degree rotation support.
 * Keeps parts at 1:1 physical mm scale unless a single net exceeds printable area.
 */
export function packSheets(
  parts: UnfoldedPart[],
  paperSize: PaperSizeKey = "a4"
): PackedSheet[] {
  const spec = PAPER_SIZES[paperSize];
  const usableW = spec.widthMm - spec.marginMm * 2;
  const usableH = spec.heightMm - spec.marginMm * 2 - HEADER_MM;

  // Sort tallest/largest first for denser packing
  const sorted = [...parts].sort(
    (a, b) =>
      Math.max(b.widthMm, b.heightMm) - Math.max(a.widthMm, a.heightMm)
  );

  const sheets: PackedSheet[] = [];

  const createSheet = (): PackedSheet => {
    const s: PackedSheet = {
      pageNumber: sheets.length + 1,
      paperSize,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
      marginMm: spec.marginMm,
      items: [],
    };
    sheets.push(s);
    return s;
  };

  let currentSheet = createSheet();
  let cursorX = spec.marginMm;
  let cursorY = spec.marginMm + HEADER_MM;
  let shelfHeight = 0;

  for (const part of sorted) {
    // Prefer orientation that fits nicely without wasting vertical height
    let rotated = false;
    let w = part.widthMm;
    let h = part.heightMm;

    if (w > usableW && h <= usableW) {
      rotated = true;
      w = part.heightMm;
      h = part.widthMm;
    } else if (h > w && h <= usableW && w <= usableH) {
      // Landscape orientation packs tighter into horizontal shelves
      rotated = true;
      w = part.heightMm;
      h = part.widthMm;
    }

    // Clamp scale only if a single net is physically bigger than the sheet
    let scale = 1;
    if (w > usableW || h > usableH) {
      scale = Math.min(usableW / w, usableH / h);
      w *= scale;
      h *= scale;
    }

    // Wrap to next shelf if needed
    if (cursorX + w > spec.widthMm - spec.marginMm + 0.01) {
      cursorX = spec.marginMm;
      cursorY += shelfHeight + GAP_MM;
      shelfHeight = 0;
    }

    // Start new page if needed
    if (cursorY + h > spec.heightMm - spec.marginMm + 0.01) {
      currentSheet = createSheet();
      cursorX = spec.marginMm;
      cursorY = spec.marginMm + HEADER_MM;
      shelfHeight = 0;
    }

    currentSheet.items.push({
      part,
      xMm: cursorX,
      yMm: cursorY,
      rotated,
      scale,
      placedWidthMm: w,
      placedHeightMm: h,
    });

    cursorX += w + GAP_MM;
    shelfHeight = Math.max(shelfHeight, h);
  }

  return sheets;
}
