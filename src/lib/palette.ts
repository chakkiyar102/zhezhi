"use client";

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Extracts 5 representative hex swatches from a photo data URL using
 * lightweight quantized histogram bucketing on an offscreen canvas.
 */
export async function extractPaletteFromDataUrl(
  dataUrl: string,
  count = 5
): Promise<string[]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const size = 48;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(["#c97830", "#f2eee6", "#2b2824"]);
        return;
      }
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      const buckets = new Map<
        string,
        { r: number; g: number; b: number; n: number }
      >();

      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 128) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        // Quantize to 32-step grid
        const key = `${r >> 5},${g >> 5},${b >> 5}`;
        const entry = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
        entry.r += r;
        entry.g += g;
        entry.b += b;
        entry.n += 1;
        buckets.set(key, entry);
      }

      const sorted = Array.from(buckets.values()).sort((a, b) => b.n - a.n);
      const chosen: Array<{ r: number; g: number; b: number }> = [];

      for (const b of sorted) {
        const avg = { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n };
        const distinct = chosen.every(
          (c) => Math.hypot(c.r - avg.r, c.g - avg.g, c.b - avg.b) > 42
        );
        if (distinct) chosen.push(avg);
        if (chosen.length >= count) break;
      }

      resolve(
        chosen.length > 0
          ? chosen.map((c) => rgbToHex(c.r, c.g, c.b))
          : ["#c97830", "#f2eee6", "#2b2824"]
      );
    };
    img.onerror = () => resolve(["#c97830", "#f2eee6", "#2b2824"]);
    img.src = dataUrl;
  });
}
