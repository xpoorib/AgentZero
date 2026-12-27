"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, Badge, btnPrimary, Card, ErrorBox, inputCls, labelCls, Spinner } from "@/components/ui";
import { FlaskConical, ListChecks, Swords } from "lucide-react";

export default function NewCompetitionPage() {
  const router = useRouter();
  const [benchmarks, setBenchmarks] = useState<any[] | null>(null);
  const [agents, setAgents] = useState<any[] | null>(null);
  const [repos, setRepos] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", benchmarkVersionId: "", repositoryId: "", agentIds: [] as string[] });

  useEffect(() => {
    (async () => {
      try {
        const [b, a, r] = await Promise.all([
          apiFetch("/api/v1/benchmarks?pageSize=100"),
          apiFetch("/api/v1/agents?pageSize=100"),
          apiFetch("/api/v1/repositories?pageSize=100").catch(() => ({ repositories: [] })),
        ]);
        setBenchmarks(b.benchmarks);
        setAgents(a.agents);
        setRepos(r.repositories || []);
        const firstVersion = b.benchmarks[0]?.currentVersion?.id || b.benchmarks[0]?.versions?.[0]?.id || "";
        setForm((f) => ({ ...f, benchmarkVersionId: firstVersion }));
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  function toggleAgent(id: string) {
    setForm((f) => ({ ...f, agentIds: f.agentIds.includes(id) ? f.agentIds.filter((x) => x !== id) : [...f.agentIds, id] }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const created = await apiFetch("/api/v1/competitions", {
        method: "POST",
        body: JSON.stringify({ name: form.name, benchmarkVersionId: form.benchmarkVersionId, repositoryId: form.repositoryId || undefined, agentIds: form.agentIds }),
      });
      router.push(`/arena/${created.competition.id}`);
    } catch (err: any) { setError(err.message); setBusy(false); }
  }

  if (!benchmarks || !agents) return <Spinner label="Loading benchmarks and agents…" />;
  if (benchmarks.length === 0) return <ErrorBox message="No benchmarks available. Run npm run db:seed to create the bundled sample benchmark." />;

  return (
    <div className="max-w-3xl">
      <h1 className="mb-1 flex items-center gap-2 text-xl font-bold"><Swords size={20} className="text-accent" /> New competition</h1>
      <p className="mb-6 text-sm text-muted">Step 1–3 of the lifecycle: name it, pick a benchmark version and (optionally) a connected repository for provenance, then choose agents. You start execution from the arena page.</p>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}

      <form onSubmit={submit} className="space-y-6">
        <Card className="p-5">
          <h2 className="mb-3 flex items-center gap-2 font-semibold"><FlaskConical size={16} className="text-accent" /> Competition</h2>
          <div className="space-y-3">
            <div>
              <label className={labelCls} htmlFor="cn">Name</label>
              <input id="cn" required className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Calculator showdown — demo agents" />
            </div>
            <div>
              <label className={labelCls} htmlFor="cb">Benchmark (latest version)</label>
              <select id="cb" required className={inputCls} value={form.benchmarkVersionId} onChange={(e) => setForm({ ...form, benchmarkVersionId: e.target.value })}>
                {benchmarks.map((b) => {
                  const v = b.currentVersion || b.versions?.[0];
                  return v ? <option key={v.id} value={v.id}>{b.name} — v{v.version} ({b.language}, {b.difficulty})</option> : null;
                })}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="cr">Repository provenance (optional)</label>
              <select id="cr" className={inputCls} value={form.repositoryId} onChange={(e) => setForm({ ...form, repositoryId: e.target.value })}>
                <option value="">Bundled benchmark snapshot (no repo)</option>
                {repos.map((r) => <option key={r.id} value={r.id}>{r.fullName}</option>)}
              </select>
              <p className="mt-1 text-xs text-muted">Bundled benchmarks execute from their versioned templates. Attach a repository when your benchmark is based on it, so reports carry provenance.</p>
            </div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-1 flex items-center gap-2 font-semibold"><ListChecks size={16} className="text-accent" /> Participating agents</h2>
          <p className="mb-3 text-xs text-muted">Every agent receives the identical task snapshot, time limit, and resources. System demonstration agents are labelled DEMO.</p>
          {agents.length === 0 && <p className="text-sm text-muted">No agents available. Register one on the Agents page first.</p>}
          <div className="space-y-2">
            {agents.map((a) => (
              <label key={a.id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-panel2 px-3 py-2.5 hover:border-accent/50">
                <input type="checkbox" className="mt-1" checked={form.agentIds.includes(a.id)} onChange={() => toggleAgent(a.id)} aria-label={`Include ${a.name}`} />
                <span className="min-w-0">
                  <span className="text-sm font-medium">{a.name}</span>{" "}
                  {a.isDemo && <Badge tone="violet">DEMO</Badge>} {!a.ownerId && <Badge>SYSTEM</Badge>}
                  <span className="block text-xs text-muted">{a.provider}{a.model ? ` · ${a.model}` : ""} · {a.kind}{a.credentials?.length ? " · credential configured" : ""}</span>
                </span>
              </label>
            ))}
          </div>
          {form.agentIds.length === 0 && <p className="mt-2 text-xs text-amber-300">Select at least one agent to create the competition.</p>}
        </Card>

        <button disabled={busy || !form.agentIds.length || !form.benchmarkVersionId} className={btnPrimary}>
          {busy ? <Spinner label="Creating…" /> : "Create competition (DRAFT)"}
        </button>
      </form>
    </div>
  );
}
