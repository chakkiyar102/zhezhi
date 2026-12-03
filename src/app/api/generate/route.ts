import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PapercraftModelSchema, type PapercraftModel } from "@/core/schema";
import { snapModelGeometry } from "@/core/snapper";

const CODEX_BIN = process.env.CODEX_BIN || "/opt/homebrew/bin/codex";
const EXTRA_PATH = `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || "/usr/bin:/bin"}`;

const SYSTEM_PROMPT = `You are a master papercraft designer. Given a user photo and/or text description, decompose the subject into a charming, foldable 3D blocky papercraft model made ONLY of simple geometric primitives ("box", "cone", "frustum", "wedge").

Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary):
{
  "title": "Short Model Title",
  "description": "One-sentence description of the paper model.",
  "palette": ["#hex1", "#hex2", "#hex3"],
  "parts": [
    {
      "id": "A",
      "name": "Body",
      "shape": "box" | "cone" | "frustum" | "wedge",
      "width": 34,
      "height": 28,
      "depth": 56,
      "topScale": 0.85,
      "segments": 8,
      "position": [0, 26, 0],
      "rotation": [0, 0, 0],
      "color": "#c97830",
      "faceColors": { "front": "#f2eee6" },
      "decals": [
        { "face": "front", "type": "circle" | "rect" | "oval" | "line", "x": 0.3, "y": 0.4, "w": 0.14, "h": 0.14, "color": "#24211c" }
      ],
      "attachTo": { "partId": "A", "face": "top", "note": "Center on top of A." }
    }
  ]
}

Critical geometry rules:
1. All dimensions & positions are in MILLIMETERS (mm). Target total height: 70–130 mm.
2. Y is UP, ground plane is Y = 0. Lowest parts must rest cleanly on Y = 0 (so position[1] = height / 2 for ground parts).
3. Every non-base part MUST include "attachTo": { "partId", "face", "note" } specifying which exact parent face ("top", "bottom", "front", "back", "left", "right") it glues flat onto.
4. Keep rotation at [0, 0, 0] for all primary structural parts (body, head, legs, torso, base) so parts glue flush face-to-face like real papercraft! Only use gentle rotations (<= 35 degrees) for small accents like ears, tails, or tusk tips.
5. Keep parts simple & foldable (6–12 parts for standard, 4–6 for simple, 10–16 for detailed).
6. Use decals (eyes, nose, windows, stripes) on "front" faces so the model has personality.`;

type Provider =
  | "codex"
  | "glm"
  | "glm-coding"
  | "commandcode"
  | "groq"
  | "openrouter"
  | "together"
  | "openai"
  | "anthropic"
  | "gemini"
  | "custom";

interface GenerateRequest {
  mode?: "generate" | "revise" | "critique";
  prompt?: string;
  imageDataUrl?: string;
  previewImageDataUrl?: string;
  palette?: string[];
  detail?: "simple" | "standard" | "detailed";
  fidelity?: "strict" | "stylized" | "creative";
  negativePrompt?: string;
  customSystemRules?: string;
  temperature?: number;
  currentModel?: PapercraftModel;
  revision?: string;
  provider?: Provider;
  apiKey?: string;
  modelName?: string;
  baseUrl?: string;
}

function cleanJsonString(raw: string): string {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1")
    .trim();
}

function extractJson(text: string): unknown {
  const withoutThink = text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^[\s\S]*?<\/think>/i, "")
    .trim();

  const fences = [...withoutThink.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  const candidate =
    fences.length > 0 ? fences[fences.length - 1][1].trim() : withoutThink;

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model did not return a JSON object.");
  }

  const slice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    return JSON.parse(cleanJsonString(slice));
  }
}

async function runWithCodexCli(
  fullPrompt: string,
  images: string[],
  modelName?: string,
  signal?: AbortSignal
): Promise<string> {
  const workDir = await mkdtemp(join(tmpdir(), "origami-codex-"));
  const outFile = join(workDir, "response.txt");
  const imageFiles: string[] = [];

  try {
    for (let i = 0; i < images.length; i++) {
      const match = images[i].match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i);
      if (!match) continue;
      const ext = match[1].replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
      const filePath = join(workDir, `input-${i}.${ext}`);
      await writeFile(filePath, Buffer.from(match[2], "base64"));
      imageFiles.push(filePath);
    }

    const args = [
      "exec",
      "--skip-git-repo-check",
      "--ephemeral",
      "--ignore-user-config",
      "--ignore-rules",
      "-o",
      outFile,
    ];
    if (modelName?.trim()) {
      args.push("-c", `model="${modelName.trim()}"`);
    }
    for (const img of imageFiles) {
      args.push("-i", img);
    }
    args.push("-");

    const { stderr, code } = await new Promise<{ stderr: string; code: number | null }>(
      (resolve, reject) => {
        if (signal?.aborted) {
          reject(new Error("Generation aborted."));
          return;
        }
        const child = spawn(CODEX_BIN, args, {
          cwd: workDir,
          env: { ...process.env, PATH: EXTRA_PATH },
          stdio: ["pipe", "pipe", "pipe"],
        });

        const onAbort = () => {
          child.kill("SIGTERM");
          reject(new Error("Generation aborted."));
        };
        signal?.addEventListener("abort", onAbort, { once: true });

        let errBuf = "";
        child.stderr.on("data", (d: Buffer) => {
          errBuf += d.toString("utf8");
        });
        child.on("error", (err) => {
          signal?.removeEventListener("abort", onAbort);
          reject(err);
        });
        child.on("close", (exitCode) => {
          signal?.removeEventListener("abort", onAbort);
          resolve({ stderr: errBuf, code: exitCode });
        });

        child.stdin.write(fullPrompt);
        child.stdin.end();
      }
    );

    if (code !== 0) {
      throw new Error(
        `Codex CLI failed (exit ${code}): ${stderr.slice(-300).trim() || "Make sure you connected your Codex subscription in the API Key drawer."}`
      );
    }

    return await readFile(outFile, "utf8");
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as GenerateRequest;
    const provider: Provider = body.provider ?? "groq";

    const detailHint =
      body.detail === "simple"
        ? "Use 4–6 simple blocky parts."
        : body.detail === "detailed"
          ? "Use 10–16 detailed parts with crisp, accurate proportions and decals."
          : "Use 7–10 well-proportioned parts.";

    const fidelity = body.fidelity ?? (body.imageDataUrl ? "strict" : "stylized");
    const fidelityRules =
      fidelity === "strict"
        ? `STRICT FIDELITY MODE (CRITICAL):
- Stick faithfully to the EXACT silhouette, proportions, colors, clothing, and visible details of the reference photo/description.
- DO NOT hallucinate or invent unrequested hats, glasses, extra stripes, logos, props, or accessories that are not present.
- Match skin tones, hair shape, garment colors, and relative limb/head/torso ratios accurately.
- Remember coordinate orientation: on front faces, decal y=0.0 is TOP (forehead/hair), y=0.45 is eyes, y=0.72 is mouth/chin.`
        : fidelity === "creative"
          ? "CREATIVE MODE: Feel free to emphasize charming stylized papercraft shapes and playful accents."
          : "STYLIZED MODE: Keep proportions faithful to the subject while simplifying cleanly into foldable papercraft blocks.";

    const negativeRules = body.negativePrompt?.trim()
      ? `\nHARD EXCLUSIONS — DO NOT INCLUDE:\n${body.negativePrompt.trim()}`
      : "";

    const customRules = body.customSystemRules?.trim()
      ? `\nUSER MODERATION RULES (HIGHEST PRIORITY):\n${body.customSystemRules.trim()}`
      : "";

    const effectiveSystemPrompt = `${SYSTEM_PROMPT}\n\n${fidelityRules}${negativeRules}${customRules}`;
    const temperature =
      typeof body.temperature === "number"
        ? Math.max(0, Math.min(1, body.temperature))
        : fidelity === "strict"
          ? 0.15
          : 0.3;

    const images: string[] = [];
    let userText = "";

    if (body.mode === "critique" && body.currentModel) {
      userText = `Here is the current papercraft JSON:\n${JSON.stringify(body.currentModel)}\n\nI have attached a 3D render of this current papercraft model${body.imageDataUrl ? " along with the original reference photo" : ""}. Carefully critique its proportions, silhouette, part alignment, colors, and facial/surface decals, then return an improved full JSON.`;
      if (body.imageDataUrl) images.push(body.imageDataUrl);
      if (body.previewImageDataUrl) images.push(body.previewImageDataUrl);
    } else if (body.currentModel && body.revision) {
      userText = `Here is the current papercraft JSON:\n${JSON.stringify(body.currentModel)}\n\nUser requested change: "${body.revision}"\nReturn the full updated JSON.`;
      if (body.imageDataUrl) images.push(body.imageDataUrl);
    } else {
      userText = `Create a printable papercraft model. ${detailHint}`;
      if (body.prompt) userText += `\nSubject description: ${body.prompt}`;
      if (body.palette && body.palette.length > 0) {
        userText += `\nPrefer these hex colors from the photo: ${body.palette.join(", ")}`;
      }
      if (body.imageDataUrl) images.push(body.imageDataUrl);
    }

    let rawText = "";

    if (provider === "codex") {
      rawText = await runWithCodexCli(
        `${effectiveSystemPrompt}\n\n${userText}\n\nRespond with ONLY the raw JSON object. Do not run tools or edit files.`,
        images,
        body.modelName,
        req.signal
      );
    } else {
      const envKeyMap: Record<Exclude<Provider, "codex">, string | undefined> = {
        glm: process.env.ZAI_API_KEY || process.env.GLM_API_KEY,
        "glm-coding": process.env.ZAI_API_KEY || process.env.GLM_API_KEY,
        commandcode: process.env.COMMAND_CODE_API_KEY || process.env.CMD_API_KEY,
        together: process.env.TOGETHER_API_KEY,
        groq: process.env.GROQ_API_KEY,
        openrouter: process.env.OPENROUTER_API_KEY,
        openai: process.env.OPENAI_API_KEY,
        anthropic: process.env.ANTHROPIC_API_KEY,
        gemini: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
        custom: process.env.CUSTOM_API_KEY,
      };

      const apiKey = (body.apiKey || envKeyMap[provider] || "").trim();
      if (!apiKey && provider !== "custom") {
        return NextResponse.json(
          {
            error: `No API key configured for ${provider}. Add one in the AI Engine settings or switch to your Codex Subscription.`,
          },
          { status: 400 }
        );
      }

      if (
        provider === "glm" ||
        provider === "glm-coding" ||
        provider === "commandcode" ||
        provider === "together" ||
        provider === "groq" ||
        provider === "openrouter" ||
        provider === "openai" ||
        provider === "custom"
      ) {
        let endpoint = "https://api.openai.com/v1/chat/completions";
        if (provider === "glm") {
          endpoint = "https://api.z.ai/api/paas/v4/chat/completions";
        } else if (provider === "glm-coding") {
          endpoint = "https://api.z.ai/api/coding/paas/v4/chat/completions";
        } else if (provider === "commandcode") {
          endpoint = "https://api.commandcode.ai/provider/v1/chat/completions";
        } else if (provider === "together") {
          endpoint = "https://api.together.xyz/v1/chat/completions";
        } else if (provider === "groq") {
          endpoint = "https://api.groq.com/openai/v1/chat/completions";
        } else if (provider === "openrouter") {
          endpoint = "https://openrouter.ai/api/v1/chat/completions";
        } else if (provider === "custom") {
          const base = (body.baseUrl || "http://127.0.0.1:11434/v1").replace(/\/+$/, "");
          endpoint = base.endsWith("/chat/completions")
            ? base
            : `${base}/chat/completions`;
        }

        const defaultModels: Record<string, string> = {
          glm: "glm-4.5",
          "glm-coding": "glm-4.7",
          commandcode: "claude-sonnet-4",
          together: "moonshotai/Kimi-K2-Instruct",
          groq: "meta-llama/llama-4-scout-17b-16e-instruct",
          openrouter: "google/gemini-2.5-flash",
          openai: "gpt-4o",
          custom: "qwen2.5:14b",
        };
        const model = body.modelName?.trim() || defaultModels[provider];

        const userContent: string | Array<Record<string, unknown>> =
          images.length === 0
            ? userText
            : [
                { type: "text", text: userText },
                ...images.map((imgUrl) => ({
                  type: "image_url",
                  image_url: { url: imgUrl },
                })),
              ];

        const payload: Record<string, unknown> = {
          model,
          temperature,
          max_tokens: 4096,
          messages: [
            { role: "system", content: effectiveSystemPrompt },
            { role: "user", content: userContent },
          ],
        };
        if (provider === "groq" || provider === "openai" || provider === "openrouter") {
          payload.response_format = { type: "json_object" };
        }

        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        if (provider === "openrouter") {
          headers["HTTP-Referer"] = "https://abhirams-mac-mini.tail17bdf4.ts.net:8445";
          headers["X-Title"] = "Zhezhi";
        }

        let res = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(payload),
          signal: req.signal,
        });

        if (!res.ok && payload.response_format) {
          delete payload.response_format;
          res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            signal: req.signal,
          });
        }

        if (!res.ok) {
          const errText = await res.text();
          return NextResponse.json(
            { error: `${provider} API error (${res.status}): ${errText.slice(0, 300)}` },
            { status: 502 }
          );
        }
        const data = await res.json();
        rawText = data.choices?.[0]?.message?.content ?? "";
      } else if (provider === "anthropic") {
        const content: Array<Record<string, unknown>> = [];
        for (const imgUrl of images) {
          const match = imgUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
          if (match) {
            content.push({
              type: "image",
              source: {
                type: "base64",
                media_type: match[1],
                data: match[2],
              },
            });
          }
        }
        content.push({ type: "text", text: userText });

        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: body.modelName?.trim() || "claude-sonnet-4-20250514",
            max_tokens: 4096,
            temperature,
            system: effectiveSystemPrompt,
            messages: [{ role: "user", content }],
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          return NextResponse.json(
            { error: `Anthropic API error (${res.status}): ${errText.slice(0, 300)}` },
            { status: 502 }
          );
        }
        const data = await res.json();
        rawText = data.content?.[0]?.text ?? "";
      } else if (provider === "gemini") {
        const model = body.modelName?.trim() || "gemini-2.5-flash";
        const parts: Array<Record<string, unknown>> = [
          { text: `${effectiveSystemPrompt}\n\n${userText}` },
        ];
        for (const imgUrl of images) {
          const match = imgUrl.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
          if (match) {
            parts.push({
              inline_data: { mime_type: match[1], data: match[2] },
            });
          }
        }

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: req.signal,
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: {
                temperature,
                responseMimeType: "application/json",
              },
            }),
          }
        );

        if (!res.ok) {
          const errText = await res.text();
          return NextResponse.json(
            { error: `Gemini API error (${res.status}): ${errText.slice(0, 300)}` },
            { status: 502 }
          );
        }
        const data = await res.json();
        rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      }
    }

const VALID_FACES = new Set([
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
  "side",
  "slope",
]);

function normalizeFace(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (VALID_FACES.has(s)) return s;
  if (s === "sides" || s === "all" || s === "lateral") return "side";
  if (s === "upper" || s === "up") return "top";
  if (s === "lower" || s === "down" || s === "base") return "bottom";
  if (s === "rear") return "back";
  return null;
}

function normalizeShape(raw: unknown): "box" | "cone" | "frustum" | "wedge" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "box";
  if (s === "box" || s === "cone" || s === "frustum" || s === "wedge") return s;
  if (s === "cylinder" || s === "prism" || s === "tube") return "frustum";
  if (s === "pyramid") return "cone";
  if (s === "ramp" || s === "triangle" || s === "triangular_prism") return "wedge";
  return "box";
}

function normalizeDecalType(raw: unknown): "circle" | "rect" | "oval" | "line" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "rect";
  if (s === "circle" || s === "rect" || s === "oval" || s === "line") return s;
  if (s === "ellipse") return "oval";
  if (s === "dot" || s === "round") return "circle";
  return "rect";
}

function toNum(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Sanitizes common harmless LLM JSON quirks (null optionals, shape/decal aliases,
 * out-of-range segments, uppercase face names) before strict Zod validation.
 */
function normalizeRawModel(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  let obj = raw as Record<string, unknown>;

  // Unwrap common wrapper keys like { model: { ... } } or { papercraft: { ... } }
  for (const wrapperKey of ["model", "papercraft", "result", "data"]) {
    const inner = obj[wrapperKey];
    if (
      !Array.isArray(obj.parts) &&
      inner &&
      typeof inner === "object" &&
      !Array.isArray(inner)
    ) {
      obj = inner as Record<string, unknown>;
      break;
    }
  }

  const rawPartsCandidate =
    obj.parts ?? obj.components ?? obj.pieces ?? obj.shapes ?? obj.primitives;
  const rawParts = Array.isArray(rawPartsCandidate) ? rawPartsCandidate : [];

  const parts = rawParts.slice(0, 32).map((item, idx) => {
    const p = (item && typeof item === "object"
      ? item
      : {}) as Record<string, unknown>;

    const shape = normalizeShape(p.shape);
    const id =
      typeof p.id === "string" && p.id.trim()
        ? p.id.trim().slice(0, 12)
        : String.fromCharCode(65 + (idx % 26));
    const name =
      typeof p.name === "string" && p.name.trim() ? p.name.trim() : `Part ${id}`;

    const width = Math.max(2, toNum(p.width, 20));
    const height = Math.max(2, toNum(p.height, 20));
    const depth = Math.max(2, toNum(p.depth, width));

    const posArr = Array.isArray(p.position) ? p.position : [0, height / 2, 0];
    const position: [number, number, number] = [
      toNum(posArr[0], 0),
      toNum(posArr[1], height / 2),
      toNum(posArr[2], 0),
    ];

    const rotArr = Array.isArray(p.rotation) ? p.rotation : [0, 0, 0];
    const rotation: [number, number, number] = [
      toNum(rotArr[0], 0),
      toNum(rotArr[1], 0),
      toNum(rotArr[2], 0),
    ];

    const out: Record<string, unknown> = {
      id,
      name,
      shape,
      width,
      height,
      depth,
      position,
      rotation,
      color:
        typeof p.color === "string" && p.color.trim()
          ? p.color.trim()
          : "#c97830",
    };

    if (p.topScale !== null && p.topScale !== undefined) {
      out.topScale = Math.max(0, Math.min(1.5, toNum(p.topScale, 0.85)));
    } else if (
      typeof p.shape === "string" &&
      p.shape.trim().toLowerCase() === "cylinder"
    ) {
      out.topScale = 1;
    }

    if (p.segments !== null && p.segments !== undefined) {
      out.segments = Math.max(3, Math.min(16, Math.round(toNum(p.segments, 8))));
    } else if (
      typeof p.shape === "string" &&
      p.shape.trim().toLowerCase() === "pyramid"
    ) {
      out.segments = 4;
    }

    if (p.faceColors && typeof p.faceColors === "object" && !Array.isArray(p.faceColors)) {
      const fc: Record<string, string> = {};
      for (const [k, v] of Object.entries(p.faceColors as Record<string, unknown>)) {
        const nf = normalizeFace(k);
        if (nf && typeof v === "string" && v.trim()) {
          fc[nf] = v.trim();
        }
      }
      if (Object.keys(fc).length > 0) out.faceColors = fc;
    }

    if (Array.isArray(p.decals)) {
      const decals = p.decals
        .map((d) => {
          if (!d || typeof d !== "object") return null;
          const dc = d as Record<string, unknown>;
          const face = normalizeFace(dc.face) ?? "front";
          return {
            face,
            type: normalizeDecalType(dc.type),
            x: toNum(dc.x, 0.5),
            y: toNum(dc.y, 0.5),
            w: toNum(dc.w, 0.15),
            h: toNum(dc.h, 0.15),
            color:
              typeof dc.color === "string" && dc.color.trim()
                ? dc.color.trim()
                : "#0a0a0a",
          };
        })
        .filter(Boolean);
      if (decals.length > 0) out.decals = decals;
    }

    if (p.attachTo && typeof p.attachTo === "object") {
      const att = p.attachTo as Record<string, unknown>;
      const partId = typeof att.partId === "string" ? att.partId.trim() : "";
      const face = normalizeFace(att.face) ?? "top";
      if (partId) {
        out.attachTo = {
          partId,
          face,
          note: typeof att.note === "string" ? att.note : undefined,
        };
      }
    }

    return out;
  });

  const palette = Array.isArray(obj.palette)
    ? obj.palette.filter((c): c is string => typeof c === "string" && c.trim().length > 0).slice(0, 8)
    : undefined;

  return {
    title:
      typeof obj.title === "string" && obj.title.trim()
        ? obj.title.trim()
        : "Custom Paper Model",
    description:
      typeof obj.description === "string" && obj.description.trim()
        ? obj.description.trim()
        : "Custom printable papercraft model.",
    palette: palette && palette.length > 0 ? palette : ["#256f82", "#f5f3ee", "#0a0a0a"],
    parts,
  };
}

    const parsed = extractJson(rawText);
    const normalized = normalizeRawModel(parsed);
    const validated = PapercraftModelSchema.safeParse(normalized);
    if (!validated.success) {
      const flat = validated.error.flatten();
      const firstIssue = validated.error.issues[0];
      const noParts =
        firstIssue?.path[0] === "parts" &&
        (!Array.isArray((normalized as { parts?: unknown })?.parts) ||
          ((normalized as { parts?: unknown[] })?.parts?.length ?? 0) === 0);
      const snippet = rawText.replace(/\s+/g, " ").trim().slice(0, 220);
      return NextResponse.json(
        {
          error: noParts
            ? `The AI returned 0 parts (it may have refused the photo or wrapped the response). Raw reply: "${snippet}"`
            : `AI returned invalid model geometry${firstIssue ? ` (${firstIssue.path.join(".")}: ${firstIssue.message})` : ""}.`,
          details: flat,
        },
        { status: 422 }
      );
    }

    const snapped = snapModelGeometry(validated.data);
    return NextResponse.json({ model: snapped });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
