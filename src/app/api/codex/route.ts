import { NextResponse } from "next/server";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const CODEX_BIN = process.env.CODEX_BIN || "/opt/homebrew/bin/codex";
const EXTRA_PATH = `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || "/usr/bin:/bin"}`;

function stripAnsi(s: string): string {
  return s.replace(/\u001b\[[0-9;]*m/g, "");
}

export async function GET() {
  try {
    const { stdout, stderr } = await execFileAsync(CODEX_BIN, ["login", "status"], {
      timeout: 8000,
      env: { ...process.env, PATH: EXTRA_PATH },
    });
    const combined = stripAnsi(`${stdout}\n${stderr}`).trim();
    const loggedIn =
      /logged in/i.test(combined) && !/not logged in/i.test(combined);
    return NextResponse.json({
      installed: true,
      loggedIn,
      statusText: combined || (loggedIn ? "Logged in" : "Not logged in"),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const notFound = /ENOENT/i.test(msg);
    const out =
      typeof (err as { stdout?: string })?.stdout === "string"
        ? stripAnsi((err as { stdout?: string }).stdout || "")
        : "";
    const errOut =
      typeof (err as { stderr?: string })?.stderr === "string"
        ? stripAnsi((err as { stderr?: string }).stderr || "")
        : "";
    const combined = `${out}\n${errOut}`.trim();
    return NextResponse.json({
      installed: !notFound,
      loggedIn: false,
      statusText: notFound
        ? "Codex CLI not found on server"
        : combined || "Not logged in",
    });
  }
}

export async function POST() {
  try {
    // Spawn `codex login --device-auth` and read the device URL + one-time code,
    // leaving the process running in the background so it completes once the user approves.
    const child = spawn(CODEX_BIN, ["login", "--device-auth"], {
      env: { ...process.env, PATH: EXTRA_PATH },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });

    const result = await new Promise<{
      url: string | null;
      code: string | null;
      raw: string;
    }>((resolve) => {
      let buf = "";
      let resolved = false;

      const tryParse = () => {
        if (resolved) return;
        const clean = stripAnsi(buf);
        const urlMatch = clean.match(/https:\/\/[^\s]+/);
        const codeMatch = clean.match(/\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/);
        if (urlMatch && codeMatch) {
          resolved = true;
          clearTimeout(timer);
          child.unref();
          resolve({
            url: urlMatch[0],
            code: codeMatch[1],
            raw: clean.trim(),
          });
        }
      };

      child.stdout?.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        tryParse();
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        tryParse();
      });

      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          const clean = stripAnsi(buf).trim();
          const urlMatch = clean.match(/https:\/\/[^\s]+/);
          const codeMatch = clean.match(/\b([A-Z0-9]{4,5}-[A-Z0-9]{4,5})\b/);
          child.unref();
          resolve({
            url: urlMatch ? urlMatch[0] : null,
            code: codeMatch ? codeMatch[1] : null,
            raw: clean || "Started Codex device login. Check server logs if no code appeared.",
          });
        }
      }, 6000);
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start Codex login" },
      { status: 500 }
    );
  }
}
