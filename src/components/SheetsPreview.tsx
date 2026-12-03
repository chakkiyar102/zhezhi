"use client";

import React from "react";
import { Download } from "lucide-react";
import type { PackedSheet } from "@/core/packer";
import type { PapercraftModel } from "@/core/schema";
import { renderSheetSvg } from "@/core/svg";
import { downloadSheetSvg } from "@/lib/pdfExport";

interface SheetsPreviewProps {
  model: PapercraftModel;
  sheets: PackedSheet[];
  selectedPartId: string | null;
}

export function SheetsPreview({
  model,
  sheets,
  selectedPartId,
}: SheetsPreviewProps) {
  return (
    <div className="h-full w-full overflow-y-auto px-6 py-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-8 pb-24">
        {sheets.map((sheet) => {
          const svg = renderSheetSvg(sheet, model, selectedPartId);
          return (
            <div
              key={sheet.pageNumber}
              className="studio-enter overflow-hidden rounded-xl border border-[#c8c3ba] bg-[#f5f3ee] shadow-md"
            >
              <div className="flex items-center justify-between border-b border-[#d3cec6] bg-[#ebe8e1] px-4 py-2.5 text-xs text-[#55514c]">
                <span className="font-mono-tech font-medium text-[#0a0a0a]">
                  Sheet {sheet.pageNumber} / {sheets.length} ·{" "}
                  {sheet.items.length} part
                  {sheet.items.length === 1 ? "" : "s"} · 1:1 scale
                </span>
                <button
                  type="button"
                  onClick={() => downloadSheetSvg(sheet, model)}
                  className="studio-btn inline-flex items-center gap-1.5 rounded-md border border-[#c8c3ba] bg-[#faf9f6] px-2.5 py-1 text-xs font-medium text-[#0a0a0a] hover:border-[#0a0a0a]"
                >
                  <Download className="h-3.5 w-3.5 text-[#256f82]" />
                  Download SVG
                </button>
              </div>
              <div
                className="w-full p-4 [&_svg]:h-auto [&_svg]:w-full"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
