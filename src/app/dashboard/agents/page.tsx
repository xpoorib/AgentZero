"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Badge, btnDanger, btnPrimary, Card, EmptyState, ErrorBox, inputCls, labelCls, Spinner } from "@/components/ui";
import { Bot, KeyRound, Power } from "lucide-react";

const KINDS: { value: string; label: string; hint: string }[] = [
  { value: "OPENAI_COMPATIBLE", label: "OpenAI-compatible API", hint: "Any chat-completions endpoint. Base URL optional (defaults to OpenAI)." },
  { value: "ANTHROPIC", label: "Anthropic", hint: "Claude Messages API." },
  { value: "GEMINI", label: "Google Gemini", hint: "Generative Language API." },
  { value: "CUSTOM_HTTP", label: "Custom HTTP endpoint", hint: "POST {task, files} → {edits:[{path,content}]} or unified diff." },
  { value: "CLI", label: "CLI agent (in sandbox)", hint: "Shell command run inside the workspace, e.g. your installed coding-agent CLI." },
  { value: "MANUAL_PATCH", label: "Manual patch", hint: "You supply a unified diff; AgentZero evaluates it like any agent." },
  { value: "REFERENCE_DEMO", label: "Reference Solver (Demo)", hint: "Demonstration agent — hardcoded fix for the sample benchmark only." },
  { value: "NOOP_DEMO", label: "Baseline No-Op (Demo)", hint: "Demonstration control agent that changes nothing." },
];

export default function DashboardAgents() {
  const [agents, setAgents] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", kind: "OPENAI_COMPATIBLE", provider: "", model: "", baseUrl: "", command: "", patchText: "", apiKey: "" });
  const [rotateFor, setRotateFor] = useState<string | null>(null);
  const [rotateKey, setRotateKey] = useState("");

  const load = useCallback(async () => {
    try { const d = await apiFetch("/api/v1/agents?pageSize=100"); setAgents(d.agents); }
    catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      await apiFetch("/api/v1/agents", { method: "POST", body: JSON.stringify({ ...form, provider: form.provider || undefined, model: form.model || undefined, baseUrl: form.baseUrl || undefined, command: form.command || undefined, patchText: form.patchText || undefined, apiKey: form.apiKey || undefined }) });
      setForm({ name: "", kind: "OPENAI_COMPATIBLE", provider: "", model: "", baseUrl: "", command: "", patchText: "", apiKey: "" });
      await load();
    } catch (err: any) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function deactivate(id: string) {
    if (!confirm("Deactivate this agent? It will no longer appear in pickers or the directory.")) return;
    await apiFetch(`/api/v1/agents/${id}`, { method: "DELETE" }).catch(() => undefined);
    await load();
  }

  async function rotate(id: string) {
    setBusy(true);
    try { await apiFetch(`/api/v1/agents/${id}`, { method: "PATCH", body: JSON.stringify({ apiKey: rotateKey }) }); setRotateFor(null); setRotateKey(""); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  const kind = KINDS.find((k) => k.value === form.kind)!;
  const needsKey = ["OPENAI_COMPATIBLE", "ANTHROPIC", "GEMINI", "CUSTOM_HTTP"].includes(form.kind);

  return (
    <div>
      <h1 className="mb-1 text-xl font-bold">Agents</h1>
      <p className="mb-6 max-w-2xl text-sm text-muted">
        Register provider-independent agents. API keys are encrypted with AES-256-GCM at rest and are <strong className="text-text">never returned by the API</strong> — only a last-4 hint is shown.
        Missing credentials are reported explicitly at run time; nothing is faked.
      </p>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="h-fit p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><Bot size={16} className="text-accent" /> Register agent</h2>
          <form onSubmit={create} className="space-y-3">
            <div><label className={labelCls} htmlFor="an">Name</label><input id="an" required className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My coding agent" /></div>
            <div><label className={labelCls} htmlFor="ak">Kind</label>
              <select id="ak" className={inputCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted">{kind.hint}</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls} htmlFor="ap">Provider label</label><input id="ap" className={inputCls} value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} placeholder="e.g. OpenAI" /></div>
              <div><label className={labelCls} htmlFor="am">Model</label><input id="am" className={inputCls} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="e.g. gpt-4o-mini" /></div>
            </div>
            {(form.kind === "OPENAI_COMPATIBLE" || form.kind === "CUSTOM_HTTP") && (
              <div><label className={labelCls} htmlFor="ab">{form.kind === "CUSTOM_HTTP" ? "Endpoint URL" : "Base URL (optional)"}</label>
                <input id="ab" className={inputCls} value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder={form.kind === "CUSTOM_HTTP" ? "https://my-agent.internal/run" : "https://api.openai.com/v1"} /></div>
            )}
            {form.kind === "CLI" && (
              <div><label className={labelCls} htmlFor="ac">Command</label><input id="ac" className={inputCls} value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="my-agent --workspace {workspace}" /></div>
            )}
            {form.kind === "MANUAL_PATCH" && (
              <div><label className={labelCls} htmlFor="apt">Unified diff</label><textarea id="apt" rows={6} className={`${inputCls} font-mono text-xs`} value={form.patchText} onChange={(e) => setForm({ ...form, patchText: e.target.value })} placeholder="diff --git a/src/… b/src/…" /></div>
            )}
            {needsKey && (
              <div><label className={labelCls} htmlFor="akey">API key (encrypted at rest)</label>
                <input id="akey" type="password" autoComplete="off" className={inputCls} value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder={form.kind === "CUSTOM_HTTP" ? "Optional bearer token" : "sk-… / AIza…"} /></div>
            )}
            <button disabled={busy} className={btnPrimary}>{busy ? <Spinner label="Saving…" /> : "Register agent"}</button>
          </form>
        </Card>

        <div className="space-y-3">
          {!agents && !error && <Spinner label="Loading agents…" />}
          {agents && agents.length === 0 && <EmptyState title="No agents yet" body="Register an LLM agent with your API key, or add the built-in demonstration agents to try the sample benchmark without credentials." />}
          {agents?.map((a) => {
            const creds = a.credentials || [];
            return (
              <Card key={a.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{a.name} {a.isDemo && <Badge tone="violet">DEMO</Badge>} {!a.ownerId && <Badge>SYSTEM</Badge>}</p>
                    <p className="text-xs text-muted">{a.provider}{a.model ? ` · ${a.model}` : ""} · {a.kind} · {a.isActive ? "active" : "inactive"}</p>
                  </div>
                  <div className="flex gap-2 text-xs">
                    <Link href={`/agents/${a.id}`} className="text-accent hover:underline">Profile</Link>
                    {a.ownerId && <button onClick={() => deactivate(a.id)} className="inline-flex items-center gap-1 text-red-300 hover:underline"><Power size={12} /> Deactivate</button>}
                  </div>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
                  <KeyRound size={12} />
                  {creds.length ? `Credential configured (…${creds[0].lastFour})` : needsKeyFor(a.kind) ? "No credential — runs will fail with an explicit configuration error" : "No credential needed for this kind"}
                </p>
                {a.ownerId && rotateFor === a.id && (
                  <div className="mt-3 flex gap-2">
                    <input type="password" autoComplete="off" className={inputCls} value={rotateKey} onChange={(e) => setRotateKey(e.target.value)} placeholder="New API key" aria-label="New API key" />
                    <button disabled={busy || !rotateKey} onClick={() => rotate(a.id)} className="shrink-0 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Rotate</button>
                  </div>
                )}
                {a.ownerId && rotateFor !== a.id && (
                  <button onClick={() => setRotateFor(a.id)} className="mt-2 text-xs text-accent hover:underline">Rotate credential</button>
                )}
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function needsKeyFor(kind: string) { return ["OPENAI_COMPATIBLE", "ANTHROPIC", "GEMINI"].includes(kind); }
