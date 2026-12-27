"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Badge, Card, EmptyState, ErrorBox, inputCls, Spinner, statusTone } from "@/components/ui";
import { Flag, Play, Swords } from "lucide-react";

export default function DashboardCompetitions() {
  const [comps, setComps] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const qs = status ? `?status=${status}` : "";
      const d = await apiFetch(`/api/v1/competitions${qs}&pageSize=100`.replace("?&", "?"));
      setComps(d.competitions); setError(null);
    } catch (e: any) { setError(e.message); }
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  async function start(id: string) {
    setBusyId(id);
    try { await apiFetch(`/api/v1/competitions/${id}/start`, { method: "POST" }); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusyId(null); }
  }
  async function cancel(id: string) {
    setBusyId(id);
    try { await apiFetch(`/api/v1/competitions/${id}/cancel`, { method: "POST" }); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusyId(null); }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-bold"><Swords size={20} className="text-accent" /> Competitions</h1>
        <div className="flex items-center gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls} style={{ width: 180 }} aria-label="Filter by status">
            <option value="">All statuses</option>
            {["DRAFT", "QUEUED", "PREPARING", "RUNNING", "EVALUATING", "COMPLETED", "FAILED", "CANCELLED"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <Link href="/dashboard/competitions/new" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">+ New</Link>
        </div>
      </div>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}
      {!comps && !error && <Spinner label="Loading competitions…" />}
      {comps && comps.length === 0 && (
        <EmptyState title="No competitions found" body="Create one from the sample benchmark to see the full lifecycle: queue → isolated execution → hidden-test evaluation → scored report." action={<Link href="/dashboard/competitions/new" className="text-sm text-accent hover:underline">Create a competition →</Link>} />
      )}
      <div className="space-y-3">
        {comps?.map((c) => (
          <Card key={c.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <Link href={`/arena/${c.id}`} className="font-medium text-accent hover:underline">{c.name}</Link>
                <p className="text-xs text-muted">
                  {c.benchmarkVersion.benchmark.name} · {c.source} · {c.runnerMode ? `${c.runnerMode} runner` : "runner pending"} · {new Date(c.createdAt).toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {c.participants.map((p: any) => `${p.agent.name}: ${p.evaluation ? `${p.evaluation.totalScore.toFixed(1)}/100` : p.status}`).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                {c.status === "DRAFT" && (
                  <button disabled={busyId === c.id} onClick={() => start(c.id)} className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"><Play size={12} /> Start</button>
                )}
                {["QUEUED", "PREPARING", "RUNNING", "EVALUATING"].includes(c.status) && (
                  <button disabled={busyId === c.id} onClick={() => cancel(c.id)} className="inline-flex items-center gap-1 rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-50"><Flag size={12} /> Cancel</button>
                )}
              </div>
            </div>
            {c.error && <p className="mt-2 text-xs text-red-300">{c.error}</p>}
          </Card>
        ))}
      </div>
    </div>
  );
}
