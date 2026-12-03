"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FlipVertical2,
  Layers,
  Loader2,
  Maximize2,
  Move,
  Pause,
  Play,
  Plus,
  RotateCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  PAPER_SIZES,
  type PaperSizeKey,
  type PapercraftModel,
  type PartSpec,
} from "@/core/schema";
import { PRESET_MODELS } from "@/core/presets";
import { unfoldModel } from "@/core/unfolder";
import { packSheets } from "@/core/packer";
import { analyzeModel } from "@/core/stability";
import { extractPaletteFromDataUrl } from "@/lib/palette";
import { downloadModelPdf } from "@/lib/pdfExport";
import { renderModelSnapshot } from "@/lib/snapshot3d";
import { SheetsPreview } from "./SheetsPreview";
import type { GizmoMode, SceneItem, ShadingMode } from "./Viewport3D";

const Viewport3D = dynamic(
  () => import("./Viewport3D").then((m) => m.Viewport3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center font-mono-tech text-xs text-[#55514c]">
        Initializing 3D viewport…
      </div>
    ),
  }
);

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

const PROVIDER_LABELS: Record<Provider, string> = {
  codex: "Codex",
  glm: "GLM",
  "glm-coding": "GLM Coding",
  commandcode: "Command Code",
  groq: "Groq",
  openrouter: "OpenRouter",
  together: "Together",
  gemini: "Gemini",
  anthropic: "Claude",
  openai: "OpenAI",
  custom: "Local",
};

const PROVIDER_MODELS: Record<Provider, Array<{ id: string; label: string }>> = {
  codex: [
    { id: "__auto__", label: "Codex Default (Auto)" },
    { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
    { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
    { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    { id: "gpt-6.1-sol", label: "GPT-6.1 Sol" },
    { id: "gpt-6-luna", label: "GPT-6 Luna" },
  ],
  glm: [
    { id: "glm-4.7", label: "GLM-4.7 (Latest)" },
    { id: "glm-4.6", label: "GLM-4.6" },
    { id: "glm-4.5v", label: "GLM-4.5V (Vision)" },
    { id: "glm-4.5", label: "GLM-4.5" },
    { id: "glm-4.5-air", label: "GLM-4.5 Air (Fast)" },
    { id: "glm-4-plus", label: "GLM-4 Plus" },
  ],
  "glm-coding": [
    { id: "glm-4.7", label: "GLM-4.7 (Coding Plan)" },
    { id: "glm-4.6", label: "GLM-4.6 (Coding Plan)" },
    { id: "glm-4.5", label: "GLM-4.5 (Coding Plan)" },
    { id: "glm-4.5-air", label: "GLM-4.5 Air (Fast)" },
  ],
  commandcode: [
    { id: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash ($100 GOAT)" },
    { id: "glm-5.3-flash", label: "GLM-5.3 Flash ($100 GOAT)" },
    { id: "ling-3.1-flash", label: "Ling 3.1 Flash ($100 GOAT)" },
    { id: "qwen-3.8-27b", label: "Qwen 3.8 27B ($70 GOAT)" },
    { id: "tencent-hy3", label: "Tencent Hy3 ($70 GOAT)" },
    { id: "glyph-cluster", label: "Glyph Cluster (∞ Free)" },
    { id: "flint", label: "Flint (∞ Free)" },
    { id: "glm-5.2", label: "GLM-5.2" },
    { id: "qwen-3.7-max", label: "Qwen 3.7 Max" },
    { id: "qwen-3.7-plus", label: "Qwen 3.7 Plus" },
    { id: "kimi-k2", label: "Kimi K2" },
    { id: "claude-sonnet-4", label: "Claude Sonnet 4 (Vision)" },
    { id: "gpt-4o", label: "GPT-4o (Vision)" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro (Vision)" },
  ],
  groq: [
    { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B" },
    { id: "meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout 17B (Vision)" },
    { id: "meta-llama/llama-4-maverick-17b-128e-instruct", label: "Llama 4 Maverick 17B (Vision)" },
    { id: "qwen/qwen3-32b", label: "Qwen 3 32B" },
    { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B" },
  ],
  openrouter: [
    { id: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (Vision)" },
    { id: "moonshotai/kimi-k2", label: "Kimi K2" },
    { id: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4 (Vision)" },
    { id: "qwen/qwen3-235b-a22b", label: "Qwen 3 235B" },
    { id: "openai/gpt-4o", label: "GPT-4o (Vision)" },
    { id: "deepseek/deepseek-r1", label: "DeepSeek R1" },
  ],
  together: [
    { id: "moonshotai/Kimi-K2-Instruct", label: "Kimi K2 Instruct" },
    { id: "Qwen/Qwen2.5-VL-72B-Instruct", label: "Qwen 2.5 VL 72B (Vision)" },
    { id: "meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8", label: "Llama 4 Maverick (Vision)" },
  ],
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Vision)" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro (Vision)" },
    { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash (Vision)" },
  ],
  anthropic: [
    { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4 (Vision)" },
    { id: "claude-3-7-sonnet-latest", label: "Claude 3.7 Sonnet (Vision)" },
    { id: "claude-3-5-haiku-latest", label: "Claude 3.5 Haiku (Fast)" },
  ],
  openai: [
    { id: "gpt-4o", label: "GPT-4o (Vision)" },
    { id: "gpt-4.1", label: "GPT-4.1 (Vision)" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini (Fast)" },
    { id: "o4-mini", label: "o4-mini (Reasoning)" },
  ],
  custom: [
    { id: "qwen2.5:14b", label: "Ollama · qwen2.5:14b" },
    { id: "llama3.2-vision", label: "Ollama · llama3.2-vision" },
    { id: "llava:13b", label: "Ollama · llava:13b" },
  ],
};

const QUICK_EDITS = [
  { label: "Simpler", text: "Simplify the model into fewer, cleaner blocky parts." },
  { label: "More detail", text: "Add more accurate detail parts and surface decals." },
  { label: "New palette", text: "Give the model a fresh, harmonious new color palette." },
  { label: "Another take", text: "Redesign the proportions for a cleaner silhouette." },
];

function makeItemId(): string {
  return `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function PapercraftStudio() {
  // Multi-item 3D Scene state (Blender-style stage!)
  const [sceneItems, setSceneItems] = useState<SceneItem[]>([
    {
      id: "item-initial",
      model: PRESET_MODELS.corgi,
      position: [0, 0, 0],
      rotationY: 0,
      scale: 1,
    },
  ]);
  const [activeItemId, setActiveItemId] = useState<string>("item-initial");

  const activeItem = useMemo(
    () => sceneItems.find((i) => i.id === activeItemId) ?? sceneItems[0],
    [sceneItems, activeItemId]
  );
  const model = activeItem.model;

  function setActiveModel(
    next: PapercraftModel | ((prev: PapercraftModel) => PapercraftModel)
  ) {
    setSceneItems((prev) =>
      prev.map((item) => {
        if (item.id !== activeItem.id) return item;
        const resolved =
          typeof next === "function" ? next(item.model) : next;
        return { ...item, model: resolved };
      })
    );
  }

  function addModelToScene(newModel: PapercraftModel) {
    const id = makeItemId();
    const offsetIndex = sceneItems.length;
    const xOffset = (offsetIndex % 2 === 1 ? 1 : -1) * Math.ceil(offsetIndex / 2) * 2.2;
    const item: SceneItem = {
      id,
      model: newModel,
      position: [xOffset, 0, 0],
      rotationY: 0,
      scale: 1,
    };
    setSceneItems((prev) => [...prev, item]);
    setActiveItemId(id);
    setSelectedPartId(null);
  }

  function duplicateSceneItem(item: SceneItem) {
    const id = makeItemId();
    const copy: SceneItem = {
      id,
      model: structuredClone(item.model),
      position: [item.position[0] + 1.8, item.position[1], item.position[2]],
      rotationY: item.rotationY,
      scale: item.scale,
    };
    setSceneItems((prev) => [...prev, copy]);
    setActiveItemId(id);
    setSelectedPartId(null);
  }

  function removeSceneItem(itemId: string) {
    if (sceneItems.length <= 1) return;
    setSceneItems((prev) => {
      const next = prev.filter((i) => i.id !== itemId);
      if (activeItemId === itemId && next[0]) {
        setActiveItemId(next[0].id);
      }
      return next;
    });
    setSelectedPartId(null);
  }

  function updateSceneItemTransform(
    itemId: string,
    next: Partial<Pick<SceneItem, "position" | "rotationY" | "scale">>
  ) {
    setSceneItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, ...next } : i))
    );
  }

  const [viewMode, setViewMode] = useState<"model" | "sheets">("model");
  const [sidebarTab, setSidebarTab] = useState<"create" | "scene" | "parts">(
    "create"
  );
  const [paperSize, setPaperSize] = useState<PaperSizeKey>("a4");
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);

  // Blender-style viewport gizmo + procedural cardstock shading mode
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("off");
  const [shadingMode, setShadingMode] = useState<ShadingMode>("contour");

  // 0 = flat nets on paper sheets, 1 = fully folded & assembled
  const [foldProgress, setFoldProgress] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);

  // Photo & generation state
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoPalette, setPhotoPalette] = useState<string[]>([]);
  const [prompt, setPrompt] = useState("");
  const [detail, setDetail] = useState<"simple" | "standard" | "detailed">(
    "standard"
  );
  const [insertTarget, setInsertTarget] = useState<"replace" | "add">("replace");
  const [revision, setRevision] = useState("");

  // Prompt moderation & fidelity controls
  const [showModeration, setShowModeration] = useState(false);
  const [fidelity, setFidelity] = useState<"strict" | "stylized" | "creative">(
    "strict"
  );
  const [temperature, setTemperature] = useState(0.15);
  const [negativePrompt, setNegativePrompt] = useState(
    "no floating parts, no unrequested hats or sunglasses, no inverted faces"
  );
  const [customSystemRules, setCustomSystemRules] = useState("");
  const [autoVerify, setAutoVerify] = useState(false);

  // AI provider & Codex subscription popover
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [provider, setProvider] = useState<Provider>("codex");
  const [selectedModel, setSelectedModel] = useState<string>(
    PROVIDER_MODELS.codex[0].id
  );
  const [customModelId, setCustomModelId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:11434/v1");
  const [liveModelsByProvider, setLiveModelsByProvider] = useState<
    Partial<Record<Provider, Array<{ id: string; label: string }>>>
  >({});
  const [isLoadingModels, setIsLoadingModels] = useState(false);

  const activeModelOptions =
    liveModelsByProvider[provider] && liveModelsByProvider[provider]!.length > 0
      ? liveModelsByProvider[provider]!
      : PROVIDER_MODELS[provider];

  const resolvedModelName =
    selectedModel === "__auto__"
      ? undefined
      : selectedModel === "__custom__"
        ? customModelId.trim() || undefined
        : selectedModel;

  const [codexStatus, setCodexStatus] = useState<{
    checked: boolean;
    installed: boolean;
    loggedIn: boolean;
    statusText: string;
  }>({ checked: false, installed: true, loggedIn: false, statusText: "" });
  const [codexAuth, setCodexAuth] = useState<{
    url: string | null;
    code: string | null;
    raw: string;
  } | null>(null);
  const [isConnectingCodex, setIsConnectingCodex] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Blender keyboard shortcuts (G = Move, R = Rotate, S = Scale, Esc = Select)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "g") setGizmoMode("translate");
      else if (k === "r") setGizmoMode("rotate");
      else if (k === "s") setGizmoMode("scale");
      else if (k === "escape") {
        setGizmoMode("off");
        setSelectedPartId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSec(0);
      return;
    }
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isGenerating]);

  function stopGeneration() {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsGenerating(false);
    setStatusNote("Generation stopped.");
  }

  const unfolded = useMemo(() => unfoldModel(model), [model]);
  const sheets = useMemo(
    () => packSheets(unfolded, paperSize),
    [unfolded, paperSize]
  );
  const metrics = useMemo(() => analyzeModel(model), [model]);
  const selectedPart = useMemo(
    () => model.parts.find((p) => p.id === selectedPartId) ?? null,
    [model.parts, selectedPartId]
  );

  const instructionPages = Math.ceil(model.parts.length / 6);
  const totalPdfPages = 1 + instructionPages + sheets.length;

  async function fetchLiveModels() {
    setIsLoadingModels(true);
    setError(null);
    try {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey: apiKey || undefined,
          baseUrl: provider === "custom" ? baseUrl.trim() || undefined : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not load models.");
        return;
      }
      if (Array.isArray(data.models) && data.models.length > 0) {
        setLiveModelsByProvider((prev) => ({ ...prev, [provider]: data.models }));
        setSelectedModel(data.models[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load models");
    } finally {
      setIsLoadingModels(false);
    }
  }

  async function checkCodexStatus() {
    try {
      const res = await fetch("/api/codex");
      const data = await res.json();
      setCodexStatus({
        checked: true,
        installed: Boolean(data.installed),
        loggedIn: Boolean(data.loggedIn),
        statusText: data.statusText || "",
      });
      if (data.loggedIn) setCodexAuth(null);
    } catch {
      setCodexStatus({
        checked: true,
        installed: false,
        loggedIn: false,
        statusText: "Could not check Codex status",
      });
    }
  }

  async function startCodexDeviceLogin() {
    setIsConnectingCodex(true);
    setError(null);
    try {
      const res = await fetch("/api/codex", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to start Codex device login.");
        return;
      }
      setCodexAuth(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to start Codex login");
    } finally {
      setIsConnectingCodex(false);
    }
  }

  useEffect(() => {
    if (showAiSettings && provider === "codex" && !codexStatus.checked) {
      checkCodexStatus();
    }
  }, [showAiSettings, provider, codexStatus.checked]);

  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setFoldProgress((prev) => {
        const next = prev + dt * 0.28;
        if (next >= 1) {
          setIsPlaying(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  function togglePlayback() {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (foldProgress >= 0.98) {
      setFoldProgress(0);
    }
    setViewMode("model");
    setIsPlaying(true);
  }

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result);
      setPhotoDataUrl(dataUrl);
      const colors = await extractPaletteFromDataUrl(dataUrl, 5);
      setPhotoPalette(colors);
    };
    reader.readAsDataURL(file);
  }

  async function runAiRequest(
    mode: "generate" | "revise" | "critique",
    revisionText?: string
  ) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setStatusNote(null);
    setIsGenerating(true);

    const commonModeration = {
      fidelity,
      temperature,
      negativePrompt: negativePrompt.trim() || undefined,
      customSystemRules: customSystemRules.trim() || undefined,
      provider,
      modelName: resolvedModelName,
      apiKey: apiKey || undefined,
      baseUrl: provider === "custom" ? baseUrl.trim() || undefined : undefined,
    };

    try {
      let previewImageDataUrl: string | undefined;
      if (mode === "critique") {
        previewImageDataUrl = renderModelSnapshot(model, {
          width: 512,
          height: 384,
        });
      }

      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(
          mode === "critique"
            ? {
                mode: "critique",
                currentModel: model,
                imageDataUrl: photoDataUrl || undefined,
                previewImageDataUrl,
                ...commonModeration,
              }
            : mode === "revise"
              ? {
                  mode: "revise",
                  currentModel: model,
                  revision: revisionText ?? revision,
                  imageDataUrl: photoDataUrl || undefined,
                  ...commonModeration,
                }
              : {
                  mode: "generate",
                  prompt: prompt || undefined,
                  imageDataUrl: photoDataUrl || undefined,
                  palette: photoPalette.length ? photoPalette : undefined,
                  detail,
                  ...commonModeration,
                }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to generate model.");
        return;
      }

      let finalModel: PapercraftModel = data.model;

      // Optional 2nd visual self-critique verification pass
      if (mode === "generate" && autoVerify) {
        setStatusNote("Verifying proportions & contours against reference…");
        const snap = renderModelSnapshot(finalModel, {
          width: 512,
          height: 384,
        });
        const verifyRes = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mode: "critique",
            currentModel: finalModel,
            imageDataUrl: photoDataUrl || undefined,
            previewImageDataUrl: snap,
            ...commonModeration,
          }),
        });
        const verifyData = await verifyRes.json();
        if (verifyRes.ok && verifyData.model) {
          finalModel = verifyData.model;
        }
        setStatusNote(null);
      }

      if (mode === "generate" && insertTarget === "add") {
        addModelToScene(finalModel);
      } else {
        setActiveModel(finalModel);
        setSelectedPartId(null);
      }

      if (mode === "revise") setRevision("");
      setFoldProgress(0);
      setViewMode("model");
      setIsPlaying(true);
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        setStatusNote("Generation stopped.");
        return;
      }
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsGenerating(false);
    }
  }

  function updatePart(partId: string, updater: (p: PartSpec) => PartSpec) {
    setActiveModel((prev) => ({
      ...prev,
      parts: prev.parts.map((p) => (p.id === partId ? updater(p) : p)),
    }));
  }

  function deletePart(partId: string) {
    setActiveModel((prev) => {
      if (prev.parts.length <= 1) return prev;
      return {
        ...prev,
        parts: prev.parts.filter((p) => p.id !== partId),
      };
    });
    setSelectedPartId(null);
  }

  function flipPartDecalsY(partId: string) {
    updatePart(partId, (p) => ({
      ...p,
      decals: p.decals?.map((d) => ({
        ...d,
        y: Math.max(0, Math.min(1, 1 - d.y)),
      })),
    }));
  }

  function rotatePartAxis(partId: string, axis: 0 | 1 | 2, deltaDeg: number) {
    updatePart(partId, (p) => {
      const next: [number, number, number] = [...p.rotation];
      next[axis] = (next[axis] + deltaDeg + 360) % 360;
      return { ...p, rotation: next };
    });
  }

  async function handleExportPdf() {
    setIsExporting(true);
    try {
      await downloadModelPdf(model, sheets, paperSize);
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <div className="drafting-grid flex h-screen w-screen flex-col overflow-hidden text-[#0a0a0a]">
      {/* Top Studio Header Bar */}
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-[#c8c3ba] bg-[#f5f3ee]/95 px-4 backdrop-blur-xs sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="./origamo-logo.png"
              alt="Zhézhǐ"
              className="h-8 w-8 rounded-lg border border-[#c8c3ba] bg-[#f7f5f0] object-cover shadow-xs"
            />
            <span className="font-display text-lg font-semibold tracking-tight text-[#0a0a0a]">
              Zhézhǐ
            </span>
          </div>

          <span className="hidden h-4 w-px bg-[#c8c3ba] md:block" />

          <div className="hidden min-w-0 items-center gap-2.5 md:flex">
            <span className="truncate text-sm font-medium text-[#0a0a0a]">
              {model.title}
            </span>
            <span className="font-mono-tech rounded-full border border-[#d3cec6] bg-[#ebe8e1] px-2 py-0.5 text-[11px] text-[#55514c]">
              {model.parts.length} parts · {metrics.heightCm} cm
              {sceneItems.length > 1 ? ` · ${sceneItems.length} in scene` : ""}
            </span>
          </div>
        </div>

        {/* Center Mode Switcher */}
        <div className="hidden items-center rounded-lg border border-[#c8c3ba] bg-[#e6e2da] p-0.5 sm:flex">
          <button
            type="button"
            title="Interactive 3D scene with cardstock contour shading and Blender-style placement"
            onClick={() => setViewMode("model")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
              viewMode === "model"
                ? "bg-[#0a0a0a] text-[#f5f3ee] shadow-xs"
                : "text-[#55514c] hover:text-[#0a0a0a]"
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            3D Scene
          </button>
          <button
            type="button"
            title="Inspect 1:1 physical-scale printable nets with mm dimensions & 50mm scale ruler"
            onClick={() => setViewMode("sheets")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
              viewMode === "sheets"
                ? "bg-[#0a0a0a] text-[#f5f3ee] shadow-xs"
                : "text-[#55514c] hover:text-[#0a0a0a]"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Cut Sheets ({sheets.length})
          </button>
        </div>

        {/* Right Studio Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Configure AI provider (Codex Subscription, Command Code, GLM, Groq, Gemini, Claude, OpenAI, or Local)"
            onClick={() => setShowAiSettings((v) => !v)}
            className={`studio-btn inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              showAiSettings
                ? "border-[#256f82] bg-[#256f82]/10 text-[#256f82]"
                : "border-[#c8c3ba] bg-[#faf9f6] text-[#0a0a0a] hover:border-[#0a0a0a]"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#256f82]" />
            <span className="hidden sm:inline">{PROVIDER_LABELS[provider]}</span>
          </button>

          <select
            aria-label="Paper size"
            title="Choose A4 or US Letter for 1:1 physical-scale cut sheet packing"
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value as PaperSizeKey)}
            className="hidden rounded-lg border border-[#c8c3ba] bg-[#faf9f6] px-2.5 py-1.5 font-mono-tech text-xs font-medium text-[#0a0a0a] outline-none focus:border-[#256f82] lg:block"
          >
            {Object.entries(PAPER_SIZES).map(([k, v]) => (
              <option key={k} value={k}>
                {k === "a4" ? "A4" : "Letter"} ({Math.round(v.widthMm)}×
                {Math.round(v.heightMm)})
              </option>
            ))}
          </select>

          <button
            type="button"
            title="Download print-ready PDF for the active model (3D cover, build guide, and 1:1 cut sheets)"
            disabled={isExporting}
            onClick={handleExportPdf}
            className="studio-btn inline-flex items-center gap-1.5 rounded-lg bg-[#256f82] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#1d5a6a] disabled:opacity-50"
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Export PDF</span>
            <span className="hidden font-mono-tech text-[10px] text-white/80 sm:inline">
              {totalPdfPages}p
            </span>
          </button>
        </div>

        {/* Floating AI / Model Settings Popover */}
        {showAiSettings && (
          <div className="studio-enter absolute top-15 right-4 z-50 w-[340px] max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-[#c8c3ba] bg-[#faf9f6] p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="font-display text-sm font-semibold text-[#0a0a0a]">
                AI Engine &amp; Model
              </span>
              <button
                type="button"
                onClick={() => setShowAiSettings(false)}
                className="rounded-md p-1 text-[#55514c] hover:bg-[#e6e2da] hover:text-[#0a0a0a]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#55514c]">Provider</span>
                <select
                  value={provider}
                  onChange={(e) => {
                    const next = e.target.value as Provider;
                    setProvider(next);
                    setSelectedModel(PROVIDER_MODELS[next][0].id);
                  }}
                  className="w-[215px] rounded-lg border border-[#c8c3ba] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0a0a0a] outline-none focus:border-[#256f82]"
                >
                  <option value="codex">Codex Subscription (ChatGPT)</option>
                  <option value="glm">GLM (Z.AI API)</option>
                  <option value="glm-coding">GLM Coding Plan (Z.AI)</option>
                  <option value="commandcode">Command Code API</option>
                  <option value="groq">Groq (Qwen / Llama)</option>
                  <option value="openrouter">OpenRouter (300+ models)</option>
                  <option value="together">Together.ai (Kimi K2)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="openai">OpenAI API</option>
                  <option value="custom">Custom / Local (Ollama)</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#55514c]">Model</span>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-[215px] rounded-lg border border-[#c8c3ba] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0a0a0a] outline-none focus:border-[#256f82]"
                >
                  {activeModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                  <option value="__custom__">Custom model ID…</option>
                </select>
              </div>

              {(provider === "commandcode" ||
                provider === "groq" ||
                provider === "openrouter" ||
                provider === "together" ||
                provider === "openai" ||
                provider === "custom") && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isLoadingModels}
                    onClick={fetchLiveModels}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#256f82] hover:underline disabled:opacity-50"
                  >
                    {isLoadingModels && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    Sync live models from {PROVIDER_LABELS[provider]}
                  </button>
                </div>
              )}

              {selectedModel === "__custom__" && (
                <input
                  type="text"
                  value={customModelId}
                  onChange={(e) => setCustomModelId(e.target.value)}
                  placeholder={`Enter custom ${provider} model ID`}
                  className="font-mono-tech w-full rounded-lg border border-[#c8c3ba] bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-[#256f82]"
                />
              )}

              {provider === "codex" ? (
                <div className="space-y-2 rounded-lg border border-[#d3cec6] bg-[#f5f3ee] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#0a0a0a]">
                      {codexStatus.loggedIn
                        ? "✓ Codex connected"
                        : codexStatus.checked
                          ? codexStatus.statusText || "Not signed in"
                          : "Checking Codex CLI…"}
                    </span>
                    <button
                      type="button"
                      onClick={checkCodexStatus}
                      className="text-[11px] font-semibold text-[#256f82] hover:underline"
                    >
                      Refresh
                    </button>
                  </div>

                  {!codexStatus.loggedIn && (
                    <button
                      type="button"
                      disabled={isConnectingCodex}
                      onClick={startCodexDeviceLogin}
                      className="studio-btn flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0a0a0a] px-3 py-2 text-xs font-semibold text-white hover:bg-[#222] disabled:opacity-50"
                    >
                      {isConnectingCodex && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Connect Codex Subscription
                    </button>
                  )}

                  {codexAuth && (
                    <div className="space-y-1.5 rounded-lg border border-[#256f82]/30 bg-white p-2.5 text-[11px]">
                      {codexAuth.url && (
                        <div>
                          1. Open{" "}
                          <a
                            href={codexAuth.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-[#256f82] underline"
                          >
                            {codexAuth.url}
                          </a>
                        </div>
                      )}
                      {codexAuth.code && (
                        <div>
                          2. Enter code{" "}
                          <span className="font-mono-tech rounded bg-[#ebe8e1] px-1.5 py-0.5 font-bold tracking-wider text-[#0a0a0a]">
                            {codexAuth.code}
                          </span>
                        </div>
                      )}
                      {!codexAuth.code && (
                        <pre className="font-mono-tech whitespace-pre-wrap text-[10px] text-[#55514c]">
                          {codexAuth.raw}
                        </pre>
                      )}
                      <div className="text-[10px] text-[#55514c]">
                        3. Approve in browser, then click <b>Refresh</b>.
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {provider === "custom" && (
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="Base URL (e.g. http://127.0.0.1:11434/v1)"
                      className="font-mono-tech w-full rounded-lg border border-[#c8c3ba] bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-[#256f82]"
                    />
                  )}
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      provider === "custom"
                        ? "Optional API key (blank for Ollama)"
                        : "Paste API key (or set env var on server)"
                    }
                    className="w-full rounded-lg border border-[#c8c3ba] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#256f82]"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Studio Body */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Studio Dock */}
        <aside className="studio-enter flex h-[45vh] w-full shrink-0 flex-col border-b border-[#c8c3ba] bg-[#f5f3ee] md:h-full md:w-[356px] md:border-r md:border-b-0">
          {/* 3-Tab Inspector Header: Create | Scene | Parts */}
          <div className="grid grid-cols-3 gap-1 border-b border-[#d3cec6] bg-[#ebe8e1]/70 p-2">
            <button
              type="button"
              onClick={() => setSidebarTab("create")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                sidebarTab === "create"
                  ? "bg-[#faf9f6] text-[#0a0a0a] shadow-xs"
                  : "text-[#55514c] hover:text-[#0a0a0a]"
              }`}
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("scene")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                sidebarTab === "scene"
                  ? "bg-[#faf9f6] text-[#0a0a0a] shadow-xs"
                  : "text-[#55514c] hover:text-[#0a0a0a]"
              }`}
            >
              Scene ({sceneItems.length})
            </button>
            <button
              type="button"
              onClick={() => setSidebarTab("parts")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                sidebarTab === "parts"
                  ? "bg-[#faf9f6] text-[#0a0a0a] shadow-xs"
                  : "text-[#55514c] hover:text-[#0a0a0a]"
              }`}
            >
              Parts ({model.parts.length})
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {sidebarTab === "create" && (
              <>
                {/* Presets */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-[10px] font-medium tracking-wider text-[#55514c] uppercase">
                      Studio Presets
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#55514c]">
                      Click to load · + adds to scene
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {Object.entries(PRESET_MODELS).map(([key, preset]) => {
                      const active = model.title === preset.title;
                      return (
                        <div
                          key={key}
                          className={`studio-card relative rounded-xl border p-2.5 text-left ${
                            active
                              ? "border-[#256f82] bg-[#faf9f6] shadow-xs"
                              : "border-[#d3cec6] bg-[#efece6] hover:border-[#0a0a0a]/40"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveModel(preset);
                              setSelectedPartId(null);
                              setError(null);
                              setFoldProgress(1);
                              setIsPlaying(false);
                            }}
                            className="w-full text-left"
                          >
                            <div className="mb-2 flex gap-1">
                              {preset.palette.slice(0, 3).map((hex) => (
                                <span
                                  key={hex}
                                  className="h-2.5 w-2.5 rounded-full border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                            <div className="truncate text-xs font-semibold text-[#0a0a0a]">
                              {preset.title.split(" ").pop()}
                            </div>
                            <div className="font-mono-tech mt-0.5 text-[10px] text-[#55514c]">
                              {preset.parts.length} parts
                            </div>
                          </button>
                          <button
                            type="button"
                            title={`Add ${preset.title} as a new object in the 3D scene`}
                            onClick={() => addModelToScene(preset)}
                            className="absolute top-1.5 right-1.5 rounded-md border border-[#c8c3ba] bg-[#faf9f6] p-0.5 text-[#55514c] hover:border-[#256f82] hover:text-[#256f82]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Photo & Prompt Generator */}
                <section className="space-y-3 rounded-xl border border-[#d3cec6] bg-[#faf9f6] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#0a0a0a]">
                      New paper model
                    </span>
                    <div className="flex rounded-md border border-[#d3cec6] bg-[#efece6] p-0.5">
                      {(
                        [
                          { id: "simple", tip: "4–6 simple blocky parts" },
                          { id: "standard", tip: "7–10 balanced parts" },
                          { id: "detailed", tip: "10–16 detailed parts" },
                        ] as const
                      ).map((lvl) => (
                        <button
                          key={lvl.id}
                          type="button"
                          title={lvl.tip}
                          onClick={() => setDetail(lvl.id)}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize transition ${
                            detail === lvl.id
                              ? "bg-[#0a0a0a] text-white"
                              : "text-[#55514c] hover:text-[#0a0a0a]"
                          }`}
                        >
                          {lvl.id}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <label
                      title="Upload or snap a photo — Zhézhǐ extracts its color palette and guides vision models"
                      className="group flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[#c8c3ba] bg-[#f5f3ee] px-3 py-3 text-center transition hover:border-[#256f82]"
                    >
                      {photoDataUrl ? (
                        <div className="w-full space-y-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photoDataUrl}
                            alt="Reference subject"
                            className="mx-auto h-24 w-full rounded-md object-cover"
                          />
                          {photoPalette.length > 0 && (
                            <div
                              title="Extracted reference colors"
                              className="flex items-center justify-center gap-1.5"
                            >
                              {photoPalette.map((hex) => (
                                <span
                                  key={hex}
                                  title={`Extracted color ${hex}`}
                                  className="h-4 w-4 rounded-full border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs font-medium text-[#55514c] group-hover:text-[#0a0a0a]">
                          <Upload className="h-4 w-4 text-[#256f82]" />
                          <span>Upload or snap a photo</span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleFileSelect(e.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                    {photoDataUrl && (
                      <button
                        type="button"
                        title="Remove uploaded photo"
                        onClick={() => {
                          setPhotoDataUrl(null);
                          setPhotoPalette([]);
                        }}
                        className="absolute top-2 right-2 rounded-full border border-[#c8c3ba] bg-[#faf9f6]/95 p-1 text-[#55514c] shadow-xs hover:text-[#0a0a0a]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !isGenerating &&
                        (prompt.trim() || photoDataUrl)
                      ) {
                        runAiRequest("generate");
                      }
                    }}
                    placeholder="Describe a subject, e.g. a red fox or Leica camera…"
                    className="w-full rounded-lg border border-[#c8c3ba] bg-white px-3 py-2 text-xs text-[#0a0a0a] outline-none placeholder:text-[#848079] focus:border-[#256f82]"
                  />

                  {/* Prompt Moderation & Fidelity Accordion */}
                  <div className="rounded-lg border border-[#d3cec6] bg-[#f5f3ee]">
                    <button
                      type="button"
                      onClick={() => setShowModeration((v) => !v)}
                      className="flex w-full items-center justify-between px-2.5 py-2 text-[11px] font-semibold text-[#0a0a0a]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-[#256f82]" />
                        Prompt Control &amp; Fidelity ({fidelity})
                      </span>
                      {showModeration ? (
                        <ChevronUp className="h-3.5 w-3.5 text-[#55514c]" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[#55514c]" />
                      )}
                    </button>

                    {showModeration && (
                      <div className="space-y-2.5 border-t border-[#d3cec6] p-2.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#55514c]">
                            Fidelity
                          </span>
                          <div className="flex rounded-md border border-[#c8c3ba] bg-white p-0.5">
                            {(["strict", "stylized", "creative"] as const).map(
                              (f) => (
                                <button
                                  key={f}
                                  type="button"
                                  title={
                                    f === "strict"
                                      ? "Strict Photo Match: forbids hallucinated accessories, matches exact colors & proportions"
                                      : f === "stylized"
                                        ? "Stylized Papercraft: balanced blocky simplification"
                                        : "Creative: freer artistic interpretation"
                                  }
                                  onClick={() => {
                                    setFidelity(f);
                                    if (f === "strict") setTemperature(0.15);
                                    else if (f === "stylized") setTemperature(0.3);
                                    else setTemperature(0.55);
                                  }}
                                  className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize ${
                                    fidelity === f
                                      ? "bg-[#256f82] text-white"
                                      : "text-[#55514c] hover:text-[#0a0a0a]"
                                  }`}
                                >
                                  {f}
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-[#55514c]">
                            <span>Temperature (lower = less hallucination)</span>
                            <span className="font-mono-tech font-semibold text-[#0a0a0a]">
                              {temperature.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={0.8}
                            step={0.05}
                            value={temperature}
                            onChange={(e) =>
                              setTemperature(Number(e.target.value))
                            }
                            className="h-1.5 w-full accent-[#256f82]"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-medium text-[#55514c]">
                            Negative prompt (do NOT include)
                          </label>
                          <input
                            type="text"
                            value={negativePrompt}
                            onChange={(e) => setNegativePrompt(e.target.value)}
                            placeholder="no sunglasses, no hat, no extra stripes…"
                            className="w-full rounded-md border border-[#c8c3ba] bg-white px-2 py-1 text-[11px] outline-none focus:border-[#256f82]"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-medium text-[#55514c]">
                            Custom moderation rules (highest priority)
                          </label>
                          <textarea
                            rows={2}
                            value={customSystemRules}
                            onChange={(e) =>
                              setCustomSystemRules(e.target.value)
                            }
                            placeholder="e.g. Match exact navy cardigan with vertical stripes, keep head 28% of height…"
                            className="w-full resize-none rounded-md border border-[#c8c3ba] bg-white px-2 py-1 text-[11px] outline-none focus:border-[#256f82]"
                          />
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#0a0a0a]">
                          <input
                            type="checkbox"
                            checked={autoVerify}
                            onChange={(e) => setAutoVerify(e.target.checked)}
                            className="accent-[#256f82]"
                          />
                          <span>
                            Auto-verify &amp; fix against photo (2-pass critique)
                          </span>
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Replace vs Add to Scene target */}
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#55514c]">Placement</span>
                    <div className="flex rounded-md border border-[#d3cec6] bg-[#efece6] p-0.5">
                      <button
                        type="button"
                        onClick={() => setInsertTarget("replace")}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          insertTarget === "replace"
                            ? "bg-[#0a0a0a] text-white"
                            : "text-[#55514c]"
                        }`}
                      >
                        Replace active
                      </button>
                      <button
                        type="button"
                        onClick={() => setInsertTarget("add")}
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          insertTarget === "add"
                            ? "bg-[#256f82] text-white"
                            : "text-[#55514c]"
                        }`}
                      >
                        + Add to scene
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      title="Generate a foldable 3D papercraft model using the selected AI provider"
                      disabled={isGenerating || (!prompt.trim() && !photoDataUrl)}
                      onClick={() => runAiRequest("generate")}
                      className="studio-btn flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#0a0a0a] px-3.5 py-2.5 text-xs font-semibold text-[#f5f3ee] hover:bg-[#1e1e1e] disabled:opacity-45"
                    >
                      {isGenerating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#7cc6d8]" />
                      )}
                      {isGenerating
                        ? `Generating… ${elapsedSec}s`
                        : insertTarget === "add"
                          ? "Generate & add to scene"
                          : "Generate paper model"}
                    </button>

                    {isGenerating && (
                      <button
                        type="button"
                        title="Interrupt and cancel the running AI generation immediately"
                        onClick={stopGeneration}
                        className="studio-btn inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        Stop
                      </button>
                    )}
                  </div>
                </section>

                {statusNote && !error && (
                  <div className="rounded-lg border border-[#c8c3ba] bg-[#efece6] px-3 py-2 text-xs text-[#55514c]">
                    {statusNote}
                  </div>
                )}

                {error && (
                  <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-900">
                    {error}
                  </div>
                )}

                {/* Revise & Visual Self-Critique */}
                <section className="space-y-2.5 border-t border-[#d3cec6] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tech text-[10px] font-medium tracking-wider text-[#55514c] uppercase">
                      Iterate
                    </span>
                    <span className="text-[10px] text-[#55514c]">
                      Edits active model in place
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={revision}
                      onChange={(e) => setRevision(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && revision.trim() && !isGenerating) {
                          runAiRequest("revise");
                        }
                      }}
                      placeholder="Make ears taller, fix shirt stripes…"
                      className="flex-1 rounded-lg border border-[#c8c3ba] bg-[#faf9f6] px-3 py-1.5 text-xs outline-none focus:border-[#256f82]"
                    />
                    <button
                      type="button"
                      title="Apply this edit to the active 3D model"
                      disabled={isGenerating || !revision.trim()}
                      onClick={() => runAiRequest("revise")}
                      className="studio-btn inline-flex items-center justify-center rounded-lg border border-[#c8c3ba] bg-[#faf9f6] px-2.5 text-[#0a0a0a] hover:border-[#0a0a0a] disabled:opacity-40"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_EDITS.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        title={chip.text}
                        disabled={isGenerating}
                        onClick={() => runAiRequest("revise", chip.text)}
                        className="studio-btn rounded-md border border-[#d3cec6] bg-[#faf9f6] px-2.5 py-1 text-[11px] font-medium text-[#0a0a0a] hover:border-[#0a0a0a] disabled:opacity-40"
                      >
                        {chip.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      title="Captures a 3D snapshot and asks a vision model to critique & refine proportions and colors"
                      disabled={isGenerating}
                      onClick={() => runAiRequest("critique")}
                      className="studio-btn inline-flex items-center gap-1 rounded-md border border-[#256f82]/40 bg-[#256f82]/10 px-2.5 py-1 text-[11px] font-semibold text-[#256f82] hover:bg-[#256f82]/15 disabled:opacity-40"
                    >
                      <Wand2 className="h-3 w-3" />
                      Auto-refine
                    </button>
                  </div>
                </section>
              </>
            )}

            {sidebarTab === "scene" && (
              /* Blender-style Multi-Item Scene Outliner */
              <div className="space-y-4">
                <p className="text-[11px] leading-snug text-[#55514c]">
                  Build multi-object paper dioramas. Select an object and press{" "}
                  <b>G</b> (Move), <b>R</b> (Rotate), or <b>S</b> (Scale) in the
                  3D viewport—or adjust values below.
                </p>

                {/* Quick Add Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(PRESET_MODELS).map(([key, preset]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => addModelToScene(preset)}
                      className="studio-btn inline-flex items-center gap-1 rounded-lg border border-[#c8c3ba] bg-[#faf9f6] px-2.5 py-1.5 text-[11px] font-medium text-[#0a0a0a] hover:border-[#256f82]"
                    >
                      <Plus className="h-3 w-3 text-[#256f82]" />
                      {preset.title.split(" ").pop()}
                    </button>
                  ))}
                </div>

                {/* Scene Items List */}
                <div className="space-y-2.5">
                  {sceneItems.map((item, idx) => {
                    const isActive = item.id === activeItem.id;
                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-3 transition ${
                          isActive
                            ? "border-[#256f82] bg-[#faf9f6] shadow-xs"
                            : "border-[#d3cec6] bg-[#efece6]/80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveItemId(item.id);
                              setSelectedPartId(null);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span className="font-mono-tech flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#0a0a0a] text-[10px] font-bold text-white">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-[#0a0a0a]">
                                {item.model.title}
                              </div>
                              <div className="font-mono-tech text-[10px] text-[#55514c]">
                                {item.model.parts.length} parts ·{" "}
                                {Math.round(item.scale * 100)}% scale
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              title="Duplicate object in scene"
                              onClick={() => duplicateSceneItem(item)}
                              className="rounded p-1 text-[#55514c] hover:bg-[#e6e2da] hover:text-[#0a0a0a]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            {sceneItems.length > 1 && (
                              <button
                                type="button"
                                title="Remove object from scene"
                                onClick={() => removeSceneItem(item.id)}
                                className="rounded p-1 text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isActive && (
                          <div className="mt-3 space-y-2 border-t border-[#e2ded6] pt-2.5 text-[11px]">
                            <div className="grid grid-cols-3 gap-1.5">
                              <label className="flex items-center gap-1 rounded border border-[#d3cec6] bg-white px-1.5 py-1">
                                <span className="font-mono-tech text-[10px] text-[#55514c]">
                                  X
                                </span>
                                <input
                                  type="number"
                                  step={0.2}
                                  value={item.position[0]}
                                  onChange={(e) =>
                                    updateSceneItemTransform(item.id, {
                                      position: [
                                        Number(e.target.value) || 0,
                                        item.position[1],
                                        item.position[2],
                                      ],
                                    })
                                  }
                                  className="font-mono-tech w-full bg-transparent text-right text-[11px] outline-none"
                                />
                              </label>
                              <label className="flex items-center gap-1 rounded border border-[#d3cec6] bg-white px-1.5 py-1">
                                <span className="font-mono-tech text-[10px] text-[#55514c]">
                                  Z
                                </span>
                                <input
                                  type="number"
                                  step={0.2}
                                  value={item.position[2]}
                                  onChange={(e) =>
                                    updateSceneItemTransform(item.id, {
                                      position: [
                                        item.position[0],
                                        item.position[1],
                                        Number(e.target.value) || 0,
                                      ],
                                    })
                                  }
                                  className="font-mono-tech w-full bg-transparent text-right text-[11px] outline-none"
                                />
                              </label>
                              <label className="flex items-center gap-1 rounded border border-[#d3cec6] bg-white px-1.5 py-1">
                                <span className="font-mono-tech text-[10px] text-[#55514c]">
                                  Rot
                                </span>
                                <input
                                  type="number"
                                  step={15}
                                  value={Math.round(
                                    (item.rotationY * 180) / Math.PI
                                  )}
                                  onChange={(e) =>
                                    updateSceneItemTransform(item.id, {
                                      rotationY:
                                        ((Number(e.target.value) || 0) *
                                          Math.PI) /
                                        180,
                                    })
                                  }
                                  className="font-mono-tech w-full bg-transparent text-right text-[11px] outline-none"
                                />
                              </label>
                            </div>

                            <div className="space-y-1">
                              <div className="flex justify-between text-[10px] text-[#55514c]">
                                <span>Scale</span>
                                <span className="font-mono-tech font-semibold text-[#0a0a0a]">
                                  {Math.round(item.scale * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.4}
                                max={2.2}
                                step={0.05}
                                value={item.scale}
                                onChange={(e) =>
                                  updateSceneItemTransform(item.id, {
                                    scale: Number(e.target.value),
                                  })
                                }
                                className="h-1.5 w-full accent-[#256f82]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {sidebarTab === "parts" && (
              /* Parts & Metrics Inspector Tab */
              <div className="space-y-4">
                <div className="space-y-2 rounded-xl border border-[#d3cec6] bg-[#faf9f6] p-3.5">
                  <h2 className="font-display text-base font-semibold text-[#0a0a0a]">
                    {model.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-[#55514c]">
                    {model.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 font-mono-tech text-[11px] text-[#55514c]">
                    <span>{metrics.heightCm} cm tall</span>
                    <span>·</span>
                    <span>~{metrics.estimatedMinutes} min</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#0a0a0a]">
                      {metrics.standsOnItsOwn ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#256f82]" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      )}
                      {metrics.standsOnItsOwn ? "Self-standing" : "Check balance"}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-[#55514c]">
                  Click any part below (or in 3D) to open the live editor (flip,
                  rotate, resize, recolor, or delete).
                </p>

                <div className="space-y-1.5">
                  {model.parts.map((part) => {
                    const active = selectedPartId === part.id;
                    return (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() =>
                          setSelectedPartId(active ? null : part.id)
                        }
                        className={`studio-card flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs ${
                          active
                            ? "border-[#256f82] bg-[#faf9f6] shadow-xs"
                            : "border-transparent bg-[#efece6]/70 hover:border-[#c8c3ba]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="font-mono-tech flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold text-white shadow-xs"
                            style={{ backgroundColor: part.color }}
                          >
                            {part.id}
                          </span>
                          <div>
                            <div className="font-medium text-[#0a0a0a]">
                              {part.name}
                            </div>
                            <div className="font-mono-tech text-[10px] text-[#55514c]">
                              {Math.round(part.width)}×{Math.round(part.height)}×
                              {Math.round(part.depth)} mm
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-tech rounded bg-[#e6e2da] px-1.5 py-0.5 text-[10px] capitalize text-[#55514c]">
                          {part.shape}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Full-Bleed Architectural 3D Drafting Viewport */}
        <main className="relative flex-1 overflow-hidden">
          {viewMode === "model" ? (
            <Viewport3D
              items={sceneItems}
              activeItemId={activeItem.id}
              activeSheets={sheets}
              selectedPartId={selectedPartId}
              onSelectItem={(id) => {
                setActiveItemId(id);
                setSelectedPartId(null);
              }}
              onSelectPart={setSelectedPartId}
              onTransformItem={(id, next) => updateSceneItemTransform(id, next)}
              foldProgress={foldProgress}
              gizmoMode={gizmoMode}
              shadingMode={shadingMode}
            />
          ) : (
            <SheetsPreview
              model={model}
              sheets={sheets}
              selectedPartId={selectedPartId}
            />
          )}

          {/* Blender-Style Viewport Gizmo & Shading Toolbar (top-left of 3D stage) */}
          {viewMode === "model" && (
            <div className="absolute top-4 left-4 z-20 flex flex-wrap items-center gap-1.5 rounded-xl border border-[#c8c3ba] bg-[#faf9f6]/92 p-1 text-[11px] shadow-md backdrop-blur-xs">
              {(
                [
                  { id: "off", label: "Select", tip: "Select parts (Esc)", icon: null },
                  { id: "translate", label: "Move", tip: "Move active model in scene (G)", icon: Move },
                  { id: "rotate", label: "Rotate", tip: "Rotate active model (R)", icon: RotateCw },
                  { id: "scale", label: "Scale", tip: "Scale active model (S)", icon: Maximize2 },
                ] as const
              ).map((tool) => {
                const Icon = tool.icon;
                const active = gizmoMode === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    title={tool.tip}
                    onClick={() => {
                      setGizmoMode(tool.id);
                      if (tool.id !== "off" && foldProgress < 0.96) {
                        setFoldProgress(1);
                        setIsPlaying(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition ${
                      active
                        ? "bg-[#0a0a0a] text-white"
                        : "text-[#55514c] hover:bg-[#e6e2da] hover:text-[#0a0a0a]"
                    }`}
                  >
                    {Icon && <Icon className="h-3 w-3" />}
                    {tool.label}
                  </button>
                );
              })}

              <span className="mx-0.5 h-4 w-px bg-[#d3cec6]" />

              <button
                type="button"
                title="Toggle procedural cardstock contour + crease-AO shading vs flat technical view"
                onClick={() =>
                  setShadingMode(shadingMode === "contour" ? "flat" : "contour")
                }
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium transition ${
                  shadingMode === "contour"
                    ? "bg-[#256f82] text-white"
                    : "text-[#55514c] hover:bg-[#e6e2da] hover:text-[#0a0a0a]"
                }`}
              >
                <Sun className="h-3 w-3" />
                {shadingMode === "contour" ? "Contour" : "Flat"}
              </button>
            </div>
          )}

          {/* Selected Part Live Inspector & Editor */}
          {selectedPart && (
            <div className="studio-enter absolute top-4 right-4 z-20 w-[268px] space-y-3 rounded-xl border border-[#c8c3ba] bg-[#faf9f6]/96 p-3.5 text-xs shadow-xl backdrop-blur-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <input
                    type="color"
                    title="Change part color"
                    value={selectedPart.color}
                    onChange={(e) =>
                      updatePart(selectedPart.id, (p) => ({
                        ...p,
                        color: e.target.value,
                      }))
                    }
                    className="h-6 w-6 cursor-pointer rounded border border-[#c8c3ba] bg-transparent p-0"
                  />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#0a0a0a]">
                      {selectedPart.id} · {selectedPart.name}
                    </div>
                    <div className="font-mono-tech text-[10px] text-[#55514c]">
                      {selectedPart.attachTo
                        ? `Glue to ${selectedPart.attachTo.partId} (${selectedPart.attachTo.face})`
                        : "Base part"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  title="Close part editor"
                  onClick={() => setSelectedPartId(null)}
                  className="rounded p-1 text-[#55514c] hover:bg-[#e6e2da] hover:text-[#0a0a0a]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  title="Flip face decals vertically"
                  onClick={() => flipPartDecalsY(selectedPart.id)}
                  className="studio-btn inline-flex items-center gap-1 rounded-md border border-[#c8c3ba] bg-[#f5f3ee] px-2 py-1 text-[11px] font-medium text-[#0a0a0a] hover:border-[#256f82]"
                >
                  <FlipVertical2 className="h-3 w-3 text-[#256f82]" />
                  Flip face
                </button>
                <button
                  type="button"
                  title="Rotate part 90° around Y"
                  onClick={() => rotatePartAxis(selectedPart.id, 1, 90)}
                  className="studio-btn inline-flex items-center gap-1 rounded-md border border-[#c8c3ba] bg-[#f5f3ee] px-2 py-1 text-[11px] font-medium text-[#0a0a0a] hover:border-[#256f82]"
                >
                  <RotateCw className="h-3 w-3 text-[#256f82]" />
                  Y 90°
                </button>
                <button
                  type="button"
                  title="Rotate part 90° around X"
                  onClick={() => rotatePartAxis(selectedPart.id, 0, 90)}
                  className="studio-btn inline-flex items-center gap-1 rounded-md border border-[#c8c3ba] bg-[#f5f3ee] px-2 py-1 text-[11px] font-medium text-[#0a0a0a] hover:border-[#256f82]"
                >
                  <RotateCw className="h-3 w-3 text-[#256f82]" />
                  X 90°
                </button>
                <button
                  type="button"
                  title="Rotate part 90° around Z"
                  onClick={() => rotatePartAxis(selectedPart.id, 2, 90)}
                  className="studio-btn inline-flex items-center gap-1 rounded-md border border-[#c8c3ba] bg-[#f5f3ee] px-2 py-1 text-[11px] font-medium text-[#0a0a0a] hover:border-[#256f82]"
                >
                  <RotateCw className="h-3 w-3 text-[#256f82]" />
                  Z 90°
                </button>
              </div>

              <div className="space-y-1">
                <span className="font-mono-tech text-[10px] text-[#55514c] uppercase">
                  Size (mm)
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { k: "width", lbl: "W" },
                      { k: "height", lbl: "H" },
                      { k: "depth", lbl: "D" },
                    ] as const
                  ).map(({ k, lbl }) => (
                    <label
                      key={k}
                      className="flex items-center gap-1 rounded-md border border-[#d3cec6] bg-white px-1.5 py-1"
                    >
                      <span className="font-mono-tech text-[10px] text-[#55514c]">
                        {lbl}
                      </span>
                      <input
                        type="number"
                        min={4}
                        max={200}
                        step={1}
                        value={Math.round(selectedPart[k])}
                        onChange={(e) => {
                          const v = Math.max(4, Number(e.target.value) || 4);
                          updatePart(selectedPart.id, (p) => ({ ...p, [k]: v }));
                        }}
                        className="font-mono-tech w-full bg-transparent text-right text-[11px] text-[#0a0a0a] outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="font-mono-tech text-[10px] text-[#55514c] uppercase">
                  Position (mm)
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["X", "Y", "Z"] as const).map((lbl, idx) => (
                    <label
                      key={lbl}
                      className="flex items-center gap-1 rounded-md border border-[#d3cec6] bg-white px-1.5 py-1"
                    >
                      <span className="font-mono-tech text-[10px] text-[#55514c]">
                        {lbl}
                      </span>
                      <input
                        type="number"
                        step={1}
                        value={Math.round(selectedPart.position[idx])}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          updatePart(selectedPart.id, (p) => {
                            const pos: [number, number, number] = [...p.position];
                            pos[idx] = v;
                            return { ...p, position: pos };
                          });
                        }}
                        className="font-mono-tech w-full bg-transparent text-right text-[11px] text-[#0a0a0a] outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[#e2ded6] pt-2">
                <button
                  type="button"
                  onClick={() =>
                    updatePart(selectedPart.id, (p) => ({
                      ...p,
                      rotation: [0, 0, 0],
                    }))
                  }
                  className="text-[11px] font-medium text-[#55514c] hover:text-[#0a0a0a]"
                >
                  Reset rotation
                </button>
                {model.parts.length > 1 && (
                  <button
                    type="button"
                    title="Delete this part"
                    onClick={() => deletePart(selectedPart.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Floating Obsidian Playback & Fold Dock */}
          <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center px-4">
            <div className="pointer-events-auto flex items-center gap-3.5 rounded-full border border-white/10 bg-[#0a0a0a]/95 px-4 py-2 text-[#dedad3] shadow-xl backdrop-blur-xs">
              <button
                type="button"
                onClick={togglePlayback}
                title={
                  isPlaying ? "Pause animation" : "Play Flat → Folded animation"
                }
                className="studio-btn flex h-7 w-7 items-center justify-center rounded-full bg-[#256f82] text-white hover:bg-[#2d849a]"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
                )}
              </button>

              {viewMode === "model" && (
                <div
                  title="Scrub from 0% (flat paper nets on sheets) to 100% (folded and assembled 3D model)"
                  className="flex items-center gap-2.5 text-xs"
                >
                  <span className="font-mono-tech text-[11px] text-[#93908a]">
                    Flat
                  </span>
                  <input
                    type="range"
                    aria-label="Fold progress"
                    min={0}
                    max={1}
                    step={0.005}
                    value={foldProgress}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setFoldProgress(Number(e.target.value));
                    }}
                    className="h-1.5 w-28 accent-[#256f82] sm:w-48"
                  />
                  <span className="font-mono-tech text-[11px] text-[#93908a]">
                    Folded
                  </span>
                  <span className="font-mono-tech hidden w-9 text-right text-[11px] text-[#dedad3] sm:inline">
                    {Math.round(foldProgress * 100)}%
                  </span>
                </div>
              )}

              <div className="flex rounded-full bg-white/10 p-0.5 text-xs sm:hidden">
                <button
                  type="button"
                  onClick={() => setViewMode("model")}
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    viewMode === "model"
                      ? "bg-[#256f82] text-white"
                      : "text-[#dedad3]"
                  }`}
                >
                  3D
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("sheets")}
                  className={`rounded-full px-2.5 py-0.5 font-medium ${
                    viewMode === "sheets"
                      ? "bg-[#256f82] text-white"
                      : "text-[#dedad3]"
                  }`}
                >
                  Sheets
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
