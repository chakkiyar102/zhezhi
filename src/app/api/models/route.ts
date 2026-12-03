import { NextResponse } from "next/server";

interface ModelsRequest {
  provider: string;
  apiKey?: string;
  baseUrl?: string;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ModelsRequest;
    const provider = body.provider;

    const envKeyMap: Record<string, string | undefined> = {
      commandcode: process.env.COMMAND_CODE_API_KEY || process.env.CMD_API_KEY,
      groq: process.env.GROQ_API_KEY,
      openrouter: process.env.OPENROUTER_API_KEY,
      together: process.env.TOGETHER_API_KEY,
      openai: process.env.OPENAI_API_KEY,
      glm: process.env.ZAI_API_KEY || process.env.GLM_API_KEY,
      "glm-coding": process.env.ZAI_API_KEY || process.env.GLM_API_KEY,
      custom: process.env.CUSTOM_API_KEY,
    };

    const apiKey = (body.apiKey || envKeyMap[provider] || "").trim();

    let url = "";
    if (provider === "commandcode") {
      url = "https://api.commandcode.ai/provider/v1/models";
    } else if (provider === "groq") {
      url = "https://api.groq.com/openai/v1/models";
    } else if (provider === "openrouter") {
      url = "https://openrouter.ai/api/v1/models";
    } else if (provider === "together") {
      url = "https://api.together.xyz/v1/models";
    } else if (provider === "openai") {
      url = "https://api.openai.com/v1/models";
    } else if (provider === "custom") {
      const base = (body.baseUrl || "http://127.0.0.1:11434/v1").replace(/\/+$/, "");
      url = `${base}/models`;
    } else {
      return NextResponse.json({ models: [] });
    }

    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(url, { headers });
    if (!res.ok) {
      const txt = await res.text();
      return NextResponse.json(
        { error: `Failed to fetch models (${res.status}): ${txt.slice(0, 200)}` },
        { status: 502 }
      );
    }

    const json = await res.json();
    const rawList: Array<Record<string, unknown>> = Array.isArray(json)
      ? json
      : Array.isArray(json.data)
        ? json.data
        : Array.isArray(json.models)
          ? json.models
          : [];

    const models = rawList
      .map((item) => {
        const id = String(item.id || item.slug || item.model || "").trim();
        if (!id) return null;
        const name =
          typeof item.name === "string" && item.name.trim()
            ? item.name.trim()
            : id;
        const label = name !== id ? `${name} (${id})` : id;
        return { id, label };
      })
      .filter((m): m is { id: string; label: string } => m !== null)
      .slice(0, 120);

    return NextResponse.json({ models });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch models" },
      { status: 500 }
    );
  }
}
