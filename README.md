<p align="center">
  <img src="public/origamo-logo.png" alt="Zhézhǐ Logo" width="112" height="112" />
</p>

<h1 align="center">Zhézhǐ (折纸)</h1>

<p align="center">
  <strong>Photo-to-printable 3D papercraft studio.</strong><br/>
  Turn any photo or idea into foldable 3D paper models with procedural cardstock shading, Blender-style scene staging, 1:1 millimeter cut sheets, and illustrated PDF build manuals.
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-0a0a0a?style=flat-square&logo=next.js" />
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-R3F-256f82?style=flat-square&logo=threedotjs" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind-v4-06b6d4?style=flat-square&logo=tailwindcss" />
</p>

---

## Highlights

- **Deterministic Pure-TS Papercraft Engine (`src/core/`):** Unfolds `box`, `cone`, `frustum`, and `wedge` primitives into exact millimeter 2D nets with tapered glue tabs, mountain fold dashes, cut lines, and projected child **glue-zone landing footprints**.
- **True `Flat ↔ Folded` 3D Hinge Animation:** Scrub or play the full transformation—from flat paper nets lying on virtual A4/Letter sheets, folding up along 90° creases, to flying together into the assembled model.
- **Procedural Cardstock Contour Shading:** ACES Filmic tone mapping, warm directional sunlight + cool sky/floor bounce lighting, 2-octave procedural cardstock bump grain, and fold-crease ambient occlusion along every seam (toggleable between **Contour** and **Flat**).
- **Multi-Item 3D Scene Builder (Blender-Style Controls):** Combine multiple models into a paper diorama. Press **`G`** (Move), **`R`** (Rotate), **`S`** (Scale), or **`Esc`** (Select) to manipulate objects directly with 3D `TransformControls` gizmos.
- **Live Direct Part Editor:** Click any part in 3D or in the **Parts** tab to flip face decals vertically, rotate in 90° steps, resize (`W / H / D` mm), nudge (`X / Y / Z` mm), recolor, or delete—updating the 3D view, cut sheets, and PDF in real time.
- **Print-Ready 1:1 Vector PDF & Cricut SVG Export:**
  - **Cover page** with offscreen isometric 3D diagram, tools list, and millimeter parts table.
  - **Illustrated step-by-step build manual** highlighting each newly attached part progressively.
  - **1:1 physical-scale cut sheets** (A4 or US Letter) with a **50 mm calibration ruler**, per-face `W×H` mm dimensions, outer net brackets, and Cricut/Silhouette semantic SVG layers (`#layer-artwork`, `#layer-score`, `#layer-cut`).
- **Multi-Provider AI & Prompt Moderation (Self-Hosted):**
  - Supports **Codex Subscription (local `codex` CLI)**, **Command Code (with live model sync)**, **GLM / GLM Coding Plan (Z.AI)**, **Groq**, **OpenRouter**, **Together.ai**, **Google Gemini**, **Anthropic Claude**, **OpenAI**, and **Custom / Local (Ollama)**.
  - Includes **Strict / Stylized / Creative** fidelity modes, temperature control, negative prompts, custom moderation rules, **Auto-verify 2-pass visual critique**, an instant **Stop** interrupt button, and a **rotated-AABB hierarchical auto-snapper**.

---

## Architecture

```mermaid
flowchart LR
    A[Photo / Prompt] --> B[Palette Extractor + Moderation Rules]
    B --> C[Vision LLM / Codex CLI]
    C --> D[JSON Normalizer & Zod Schema]
    D --> E[Rotated-AABB Hierarchical Snapper]
    E --> F[Three.js Stage & Hinge-Tree Folding]
    E --> G[2D Net Unfolder & Glue-Zone Projector]
    G --> H[A4 / Letter Shelf Packer]
    H --> I[1:1 Cricut SVG + Illustrated 3D PDF Manual]
```

---

## Project Structure

```text
src/
├── core/                  # Pure TypeScript geometry & unfolding engine (UI-agnostic)
│   ├── schema.ts          # Zod schemas for primitives, decals, attachments, paper sizes
│   ├── presets.ts         # Built-in offline models (Pembroke Corgi, Lighthouse, Tin Robot)
│   ├── snapper.ts         # Rotated 3D AABB + BFS hierarchical contact snapper
│   ├── unfolder.ts        # Deterministic box/cone/frustum/wedge net unfolder + glue zones
│   ├── packer.ts          # A4 / US Letter shelf bin-packer with 90° auto-rotation
│   ├── stability.ts       # Height, build-time, and center-of-mass stability analyzer
│   └── svg.ts             # 1:1 mm SVG renderer with 50mm scale ruler & Cricut layers
├── components/
│   ├── PapercraftStudio.tsx  # Main studio UI, Scene outliner, Direct Part Editor, AI settings
│   ├── Viewport3D.tsx        # Three.js R3F stage, cardstock shading, TransformControls
│   └── SheetsPreview.tsx     # Live cut-sheet viewer & per-sheet SVG export
├── lib/
│   ├── snapshot3d.ts      # Offscreen Three.js orthographic renderer for PDF & self-critique
│   ├── pdfExport.ts       # Multi-page vector PDF manual + 1:1 cut sheet generator
│   └── palette.ts         # Client-side quantized photo color swatch extractor
└── app/api/               # Self-hosted server routes (stripped on static GitHub Pages)
    ├── generate/route.ts  # Multi-provider AI generation, revision, critique & Codex CLI
    ├── models/route.ts    # Live model list sync (Command Code, Groq, OpenRouter, etc.)
    └── codex/route.ts     # Local Codex CLI login status & device-auth flow
```

---

## Quick Start (Local / Self-Hosted)

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000`. All 3 studio presets, 3D scene staging, direct part editing, SVG export, and illustrated PDF export work immediately with **zero API key**.

To enable AI photo-to-papercraft generation, click the provider button in the top-right bar to enter an API key (or connect your local **Codex** CLI subscription), or set environment variables on the server:

```bash
TOGETHER_API_KEY=...
GROQ_API_KEY=...
ZAI_API_KEY=...
COMMAND_CODE_API_KEY=...
OPENROUTER_API_KEY=...
GOOGLE_GENERATIVE_AI_API_KEY=...
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...
```

---

## GitHub Pages vs. Self-Hosted

| Feature | GitHub Pages (Static) | Self-Hosted (Node / Mac mini) |
|---|---|---|
| 3D Presets, Scene Builder, Blender Gizmos (`G`/`R`/`S`) | Yes | Yes |
| Procedural Cardstock Contour Shading & `Flat ↔ Folded` | Yes | Yes |
| Direct Part Editor (Flip, Rotate, Resize, Recolor) | Yes | Yes |
| 1:1 Cut Sheets, 50 mm Scale Ruler, Cricut SVG & PDF Manual | Yes | Yes |
| AI Generation, Live Model Sync & Local Codex CLI (`/api/*`) | Requires self-hosted backend | Yes |

### Self-Hosting on macOS (Tailscale + `launchd`)

A sample LaunchAgent plist is included in [`deploy/com.abhiram.origami-builder.plist`](deploy/com.abhiram.origami-builder.plist):

```bash
pnpm build
cp deploy/com.abhiram.origami-builder.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.abhiram.origami-builder.plist
tailscale serve --bg --https=8445 http://127.0.0.1:3000
```
