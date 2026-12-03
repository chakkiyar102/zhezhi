"use client";

import { jsPDF } from "jspdf";
import "svg2pdf.js";
import {
  PAPER_SIZES,
  type PaperSizeKey,
  type PapercraftModel,
} from "@/core/schema";
import type { PackedSheet } from "@/core/packer";
import { renderSheetSvg } from "@/core/svg";
import { analyzeModel } from "@/core/stability";
import { renderModelSnapshot } from "./snapshot3d";

function parseSvgString(svgText: string): SVGSVGElement {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  return doc.documentElement as unknown as SVGSVGElement;
}

export async function downloadModelPdf(
  model: PapercraftModel,
  sheets: PackedSheet[],
  paperSize: PaperSizeKey
): Promise<void> {
  const spec = PAPER_SIZES[paperSize];
  const metrics = analyzeModel(model);
  const m = 15;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [spec.widthMm, spec.heightMm],
  });

  // ── Page 1: Illustrated Cover Sheet ───────────────────────────────
  pdf.setFillColor(245, 243, 238);
  pdf.rect(0, 0, spec.widthMm, spec.heightMm, "F");

  pdf.setTextColor(37, 111, 130);
  pdf.setFont("courier", "bold");
  pdf.setFontSize(8.5);
  pdf.text("ZHEZHI STUDIO", m, 15);

  pdf.setTextColor(10, 10, 10);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.text(model.title, m, 24);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(92, 85, 74);
  const descLines = pdf.splitTextToSize(model.description, spec.widthMm - m * 2);
  pdf.text(descLines, m, 32);

  pdf.setFont("courier", "normal");
  pdf.setFontSize(9);
  pdf.text(
    `${model.parts.length} parts  ·  ${sheets.length} cut sheet${sheets.length === 1 ? "" : "s"}  ·  ~${metrics.estimatedMinutes} min  ·  ${metrics.heightCm} cm tall`,
    m,
    43
  );

  // Full 3D isometric cover diagram
  const coverImg = renderModelSnapshot(model, { width: 800, height: 600 });
  const imgW = spec.widthMm - m * 2;
  const imgH = imgW * 0.62;
  pdf.setDrawColor(223, 214, 197);
  pdf.setLineWidth(0.35);
  pdf.roundedRect(m, 49, imgW, imgH, 3, 3, "S");
  pdf.addImage(coverImg, "PNG", m + 1, 50, imgW - 2, imgH - 2);

  // Bottom 3-column guide
  const colY = 54 + imgH + 6;
  const colW = (spec.widthMm - m * 2 - 10) / 3;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(36, 33, 28);
  pdf.text("You will need", m, colY);
  pdf.text("Reading the sheets", m + colW + 5, colY);
  pdf.text("Parts", m + (colW + 5) * 2, colY);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(92, 85, 74);
  pdf.text(
    pdf.splitTextToSize(
      "Print at 100% scale (Actual Size) on 160–220 gsm cardstock. Scissors or craft knife, metal ruler, bone folder, and white craft glue.",
      colW
    ),
    m,
    colY + 6
  );
  pdf.text(
    pdf.splitTextToSize(
      "Solid line: Cut.\nDashed line: Mountain fold.\nShaded trapezoid: Glue tab (tuck inside).\nDashed box: Glue target zone for child parts.",
      colW
    ),
    m + colW + 5,
    colY + 6
  );

  pdf.setFontSize(7.5);
  model.parts.slice(0, 14).forEach((p, idx) => {
    const dim = `${Math.round(p.width)}×${Math.round(p.height)}×${Math.round(p.depth)}`;
    const maxName = p.name.length > 14 ? `${p.name.slice(0, 13)}…` : p.name;
    pdf.text(
      `${p.id} ${maxName} (${dim})`,
      m + (colW + 5) * 2,
      colY + 6 + idx * 4.2
    );
  });

  // ── Page 2+: Illustrated Step-by-Step "How to build it" Manual ────
  const perPage = 6;
  const cols = 2;
  const rows = 3;
  const cellGap = 6;
  const cellW = (spec.widthMm - m * 2 - cellGap * (cols - 1)) / cols;
  const cellH = (spec.heightMm - m * 2 - 18 - cellGap * (rows - 1)) / rows;

  for (let start = 0; start < model.parts.length; start += perPage) {
    pdf.addPage([spec.widthMm, spec.heightMm], "portrait");
    pdf.setFillColor(251, 248, 241);
    pdf.rect(0, 0, spec.widthMm, spec.heightMm, "F");

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(14);
    pdf.setTextColor(36, 33, 28);
    pdf.text("How to build it", m, m + 5);

    pdf.setFont("courier", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(110, 103, 91);
    pdf.text(
      `${model.title}  ·  Steps ${start + 1}–${Math.min(start + perPage, model.parts.length)}`,
      spec.widthMm - m,
      m + 5,
      { align: "right" }
    );

    const slice = model.parts.slice(start, start + perPage);
    slice.forEach((part, idx) => {
      const globalIdx = start + idx;
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = m + col * (cellW + cellGap);
      const cy = m + 12 + row * (cellH + cellGap);

      pdf.setDrawColor(223, 214, 197);
      pdf.setLineWidth(0.3);
      pdf.roundedRect(cx, cy, cellW, cellH, 2.5, 2.5, "S");

      // Step title + exact mm dimensions (truncated cleanly inside card width)
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.8);
      pdf.setTextColor(10, 10, 10);
      const rawTitle = `${part.id} · ${part.name} (${Math.round(part.width)}×${Math.round(part.height)}×${Math.round(part.depth)} mm)`;
      const safeTitle =
        rawTitle.length > 40 ? `${rawTitle.slice(0, 39)}…` : rawTitle;
      pdf.text(safeTitle, cx + 3.5, cy + 6);

      // Step instruction note
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7.8);
      pdf.setTextColor(92, 85, 74);
      const note =
        part.attachTo?.note ??
        "Fold into shape, glue tabs inside, and set as the base.";
      const noteLines = pdf.splitTextToSize(note, cellW - 7).slice(0, 2);
      pdf.text(noteLines, cx + 3.5, cy + 11);

      // Progressive 3D assembly snapshot highlighting this part
      const stepImg = renderModelSnapshot(model, {
        width: 480,
        height: 360,
        upToIndex: globalIdx,
      });
      const picY = cy + 18;
      const picH = cellH - 21;
      const picW = Math.min(cellW - 7, picH * (4 / 3));
      const picX = cx + (cellW - picW) / 2;
      pdf.addImage(stepImg, "PNG", picX, picY, picW, picH);
    });
  }

  // ── Cut Sheets (1:1 Physical Vector Scale) ────────────────────────
  for (const sheet of sheets) {
    pdf.addPage([spec.widthMm, spec.heightMm], "portrait");
    const sheetSvg = parseSvgString(renderSheetSvg(sheet, model, null));
    await pdf.svg(sheetSvg, {
      x: 0,
      y: 0,
      width: spec.widthMm,
      height: spec.heightMm,
    });
  }

  const slug = model.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  pdf.save(`zhezhi-${slug || "model"}-${paperSize}.pdf`);
}

export function downloadSheetSvg(
  sheet: PackedSheet,
  model: PapercraftModel
): void {
  const svgText = renderSheetSvg(sheet, model, null);
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const slug = model.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  a.href = url;
  a.download = `${slug || "papercraft"}-sheet-${sheet.pageNumber}.svg`;
  a.click();
  URL.revokeObjectURL(url);
}
