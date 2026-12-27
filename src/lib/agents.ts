import fs from "node:fs/promises";
import path from "node:path";
import { applyUnifiedPatch, listFiles, runShell, writeWorkspaceFile, type RunnerMode } from "./runner";

/**
 * Provider-independent agent adapters (§7).
 *
 * Every adapter receives the same workspace snapshot and the same task, and
 * returns an {@link AgentRunResult}. Credentials arrive decrypted on the
 * server only — they are never stored on the participant, never logged, and
 * never returned by any API.
 *
 * Demonstration agents (REFERENCE_DEMO / NOOP_DEMO) run REALLY — files are
 * edited, tests are executed, scores are computed — but they are labelled
 * `isDemo` end-to-end and excluded from "official" verification.
 */

export interface AgentFileContext {
  path: string;
  content: string;
}

export interface AgentContext {
  workspace: string;
  task: string;
  expectedBehavior: string;
  files: AgentFileContext[];
  timeLimitSec: number;
  runner: RunnerMode;
  agent: {
    id: string;
    kind: string;
    name: string;
    model: string | null;
    baseUrl: string | null;
    command: string | null;
    patchText: string | null;
    configJson: string;
  };
  credential: string | null;
  benchmarkSlug: string;
  onProgress?: (message: string) => Promise<void> | void;
}

export interface AgentRunResult {
  outcome: "COMPLETED" | "TIMEOUT" | "ERROR";
  durationMs: number;
  summary: string;
  tokenUsage: number | null;
  costUsd: number | null;
}

export interface AgentAdapter {
  run(ctx: AgentContext): Promise<AgentRunResult>;
}

async function timed<T>(fn: () => Promise<T>): Promise<{ result: T; durationMs: number }> {
  const t0 = Date.now();
  const result = await fn();
  return { result, durationMs: Date.now() - t0 };
}

export async function collectAgentFiles(workspace: string): Promise<AgentFileContext[]> {
  const files: AgentFileContext[] = [];
  let budget = 200_000;
  for (const rel of await listFiles(workspace)) {
    if (!rel.startsWith("src/") && !rel.startsWith("tests/visible/") && rel !== "README.md") continue;
    if (rel.endsWith(".mjs") && files.some((f) => f.path === rel.replace(/\.mjs$/, ".ts"))) continue;
    try {
      const content = await fs.readFile(path.join(workspace, rel), "utf8");
      if (content.length > budget) continue;
      budget -= content.length;
      files.push({ path: rel, content });
    } catch {
      /* skip binary */
    }
  }
  return files;
}

// ---------------------------------------------------------------------------
// Parsing helpers shared by LLM adapters
// ---------------------------------------------------------------------------

interface FileEdit { path: string; content: string }

async function applyParsedOutput(workspace: string, text: string): Promise<string> {
  // 1) JSON {"edits":[{"path","content"}]} anywhere in the reply
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      const edits: FileEdit[] = Array.isArray(parsed?.edits) ? parsed.edits : [];
      if (edits.length) {
        for (const e of edits) {
          if (typeof e.path === "string" && typeof e.content === "string") {
            await writeWorkspaceFile(workspace, e.path, e.content);
          }
        }
        return `Applied ${edits.length} file edit(s) returned by the model.`;
      }
      if (typeof parsed?.patch === "string" && parsed.patch.trim()) {
        await applyUnifiedPatch(workspace, parsed.patch);
        return "Applied unified-diff patch returned by the model.";
      }
    } catch {
      /* fall through to diff parsing */
    }
  }
  // 2) ```diff ... ``` fence
  const diffMatch = text.match(/```(?:diff|patch)?\s*([\s\S]*?)```/);
  const candidate = diffMatch ? diffMatch[1] : text.includes("@@") ? text : null;
  if (candidate && candidate.includes("diff --git")) {
    await applyUnifiedPatch(workspace, candidate);
    return "Applied unified-diff patch returned by the model.";
  }
  throw new Error("Model response contained no parseable file edits or patch. No changes were applied.");
}

function buildPrompt(ctx: AgentContext): string {
  const fileBlock = ctx.files.map((f) => `--- FILE: ${f.path} ---\n${f.content}`).join("\n\n");
  return [
    "You are an autonomous software engineering agent. Fix the code in this repository so the described task is complete and all tests pass.",
    "",
    `# Task\n${ctx.task}`,
    ctx.expectedBehavior ? `\n# Expected behaviour\n${ctx.expectedBehavior}` : "",
    "",
    "# Repository files",
    fileBlock,
    "",
    'Respond with ONLY a JSON object of the form {"edits":[{"path":"src/example.ts","content":"<full new file content>"}]}.',
    "Include the COMPLETE new content of every changed file. Do not modify tests. Do not include explanations.",
  ].join("\n");
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<any> {
  const { guardedFetch } = await import("./urlguard");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let current = url;
    for (let hop = 0; hop <= 3; hop++) {
      // SSRF guard: validated pre-flight AND again at connect time (DNS
      // rebinding defence) on the initial URL and every redirect hop.
      const res = await guardedFetch(current, { ...init, redirect: "manual", signal: ctrl.signal });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error(`Provider HTTP ${res.status} redirect without location`);
        current = new URL(loc, current).toString();
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new Error(`Provider HTTP ${res.status}: ${text.slice(0, 300)}`);
      return JSON.parse(text);
    }
    throw new Error("Provider redirected too many times");
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------

export const noopDemoAdapter: AgentAdapter = {
  async run(ctx) {
    const { durationMs } = await timed(async () => {
      await ctx.onProgress?.("Demonstration control agent: intentionally making no changes.");
    });
    return { outcome: "COMPLETED", durationMs, summary: "DEMONSTRATION control agent — made no changes (baseline).", tokenUsage: 0, costUsd: 0 };
  },
};

/** Reference fix for the bundled calculator benchmark ONLY. Clearly a demo. */
const CALCULATOR_REFERENCE_FIX = `export function add(a: number, b: number): number {
  return a + b;
}

export function subtract(a: number, b: number): number {
  return a - b;
}

export function multiply(a: number, b: number): number {
  return a * b;
}

export function divide(a: number, b: number): number {
  if (b === 0) {
    throw new RangeError("Division by zero");
  }
  const rounded = Math.round((a / b) * 1e10) / 1e10;
  return rounded === 0 ? 0 : rounded; // normalize -0 (e.g. divide(0, -5))
}

export function sumAll(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}
`;

export const referenceDemoAdapter: AgentAdapter = {
  async run(ctx) {
    const { durationMs } = await timed(async () => {
      await ctx.onProgress?.("Demonstration reference agent: applying its built-in fix for the sample benchmark.");
      const target = path.join(ctx.workspace, "src/calculator.ts");
      try {
        await fs.access(target);
      } catch {
        throw new Error("Reference demo agent only supports the bundled 'Fix Broken Calculator' sample benchmark (src/calculator.ts not found).");
      }
      await writeWorkspaceFile(ctx.workspace, "src/calculator.ts", CALCULATOR_REFERENCE_FIX);
    });
    return { outcome: "COMPLETED", durationMs, summary: "DEMONSTRATION reference agent — applied the built-in sample-benchmark fix.", tokenUsage: 0, costUsd: 0 };
  },
};

export const manualPatchAdapter: AgentAdapter = {
  async run(ctx) {
    const { durationMs } = await timed(async () => {
      if (!ctx.agent.patchText?.trim()) throw new Error("Manual-patch agent has no patch configured. Add a unified diff to the agent configuration.");
      await ctx.onProgress?.("Applying the owner-supplied unified diff.");
      await applyUnifiedPatch(ctx.workspace, ctx.agent.patchText);
    });
    return { outcome: "COMPLETED", durationMs, summary: "Applied owner-supplied unified diff.", tokenUsage: null, costUsd: null };
  },
};

export const cliAdapter: AgentAdapter = {
  async run(ctx) {
    // Arbitrary shell commands must never execute on the host (local runner).
    // They are only permitted inside the disposable Docker sandbox.
    if (ctx.runner !== "docker") {
      throw new Error("CLI agents require the Docker runner (RUNNER_MODE=docker). Refusing to execute an arbitrary shell command in the local workspace runner.");
    }
    if (!ctx.agent.command?.trim()) throw new Error("CLI agent has no command configured.");
    await ctx.onProgress?.(`Running configured CLI agent command in the sandbox.`);
    const command = ctx.agent.command.replaceAll("{workspace}", ctx.workspace);
    const started = Date.now();
    const result = await runShell(command, { cwd: ctx.workspace, timeoutMs: ctx.timeLimitSec * 1000, runner: ctx.runner });
    const durationMs = Date.now() - started;
    if (result.timedOut) return { outcome: "TIMEOUT", durationMs, summary: `CLI agent exceeded the ${ctx.timeLimitSec}s time limit.`, tokenUsage: null, costUsd: null };
    if (result.exitCode !== 0) return { outcome: "ERROR", durationMs, summary: `CLI agent exited with code ${result.exitCode}: ${(result.stderr || result.stdout).slice(0, 500)}`, tokenUsage: null, costUsd: null };
    return { outcome: "COMPLETED", durationMs, summary: "CLI agent completed.", tokenUsage: null, costUsd: null };
  },
};

export const customHttpAdapter: AgentAdapter = {
  async run(ctx) {
    const endpoint = ctx.agent.baseUrl;
    if (!endpoint) throw new Error("Custom HTTP agent has no endpoint URL configured.");
    await ctx.onProgress?.(`POSTing task to custom agent endpoint.`);
    const { result, durationMs } = await timed(async () => {
      const body = await fetchJson(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...(ctx.credential ? { authorization: `Bearer ${ctx.credential}` } : {}) },
        body: JSON.stringify({ task: ctx.task, expectedBehavior: ctx.expectedBehavior, files: ctx.files, timeLimitSec: ctx.timeLimitSec }),
      }, Math.min(ctx.timeLimitSec * 1000, 600_000));
      const text = typeof body === "string" ? body : JSON.stringify(body);
      const summary = await applyParsedOutput(ctx.workspace, text);
      return { summary, tokenUsage: typeof body?.usage?.totalTokens === "number" ? body.usage.totalTokens : null };
    });
    return { outcome: "COMPLETED", durationMs, summary: result.summary, tokenUsage: result.tokenUsage, costUsd: null };
  },
};

function requireCredential(ctx: AgentContext, providerName: string): string {
  if (!ctx.credential) throw new Error(`${providerName} agent has no API credential configured. Add one to the agent (it is stored encrypted).`);
  return ctx.credential;
}

export const openAiCompatibleAdapter: AgentAdapter = {
  async run(ctx) {
    const apiKey = requireCredential(ctx, "OpenAI-compatible");
    const base = (ctx.agent.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
    const model = ctx.agent.model || "gpt-4o-mini";
    await ctx.onProgress?.(`Calling OpenAI-compatible API (model ${model}).`);
    const { result, durationMs } = await timed(async () => {
      const body = await fetchJson(`${base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: "You are a precise software engineering agent. Reply with JSON only." },
            { role: "user", content: buildPrompt(ctx) },
          ],
          temperature: 0,
        }),
      }, Math.min(ctx.timeLimitSec * 1000, 600_000));
      const text = body?.choices?.[0]?.message?.content ?? "";
      const summary = await applyParsedOutput(ctx.workspace, text);
      return { summary, tokenUsage: typeof body?.usage?.total_tokens === "number" ? body.usage.total_tokens : null };
    });
    return { outcome: "COMPLETED", durationMs, summary: result.summary, tokenUsage: result.tokenUsage, costUsd: null };
  },
};

export const anthropicAdapter: AgentAdapter = {
  async run(ctx) {
    const apiKey = requireCredential(ctx, "Anthropic");
    const model = ctx.agent.model || "claude-sonnet-4-5";
    await ctx.onProgress?.(`Calling Anthropic API (model ${model}).`);
    const { result, durationMs } = await timed(async () => {
      const body = await fetchJson("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({
          model,
          max_tokens: 8192,
          system: "You are a precise software engineering agent. Reply with JSON only.",
          messages: [{ role: "user", content: buildPrompt(ctx) }],
        }),
      }, Math.min(ctx.timeLimitSec * 1000, 600_000));
      const text = (body?.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
      const summary = await applyParsedOutput(ctx.workspace, text);
      const usage = typeof body?.usage?.input_tokens === "number" ? body.usage.input_tokens + (body.usage.output_tokens ?? 0) : null;
      return { summary, tokenUsage: usage };
    });
    return { outcome: "COMPLETED", durationMs, summary: result.summary, tokenUsage: result.tokenUsage, costUsd: null };
  },
};

export const geminiAdapter: AgentAdapter = {
  async run(ctx) {
    const apiKey = requireCredential(ctx, "Google Gemini");
    const model = ctx.agent.model || "gemini-2.0-flash";
    await ctx.onProgress?.(`Calling Google Gemini API (model ${model}).`);
    const { result, durationMs } = await timed(async () => {
      const body = await fetchJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: buildPrompt(ctx) }] }], generationConfig: { temperature: 0 } }),
        },
        Math.min(ctx.timeLimitSec * 1000, 600_000)
      );
      const text = body?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("\n") ?? "";
      const summary = await applyParsedOutput(ctx.workspace, text);
      return { summary, tokenUsage: typeof body?.usageMetadata?.totalTokenCount === "number" ? body.usageMetadata.totalTokenCount : null };
    });
    return { outcome: "COMPLETED", durationMs, summary: result.summary, tokenUsage: result.tokenUsage, costUsd: null };
  },
};

export function adapterForKind(kind: string): AgentAdapter {
  switch (kind) {
    case "OPENAI_COMPATIBLE": return openAiCompatibleAdapter;
    case "ANTHROPIC": return anthropicAdapter;
    case "GEMINI": return geminiAdapter;
    case "CUSTOM_HTTP": return customHttpAdapter;
    case "CLI": return cliAdapter;
    case "MANUAL_PATCH": return manualPatchAdapter;
    case "REFERENCE_DEMO": return referenceDemoAdapter;
    case "NOOP_DEMO": return noopDemoAdapter;
    default: throw new Error(`Unknown agent kind: ${kind}`);
  }
}

export function kindNeedsCredential(kind: string): boolean {
  return ["OPENAI_COMPATIBLE", "ANTHROPIC", "GEMINI"].includes(kind);
}
