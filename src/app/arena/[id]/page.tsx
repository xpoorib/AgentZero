"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiFetch, Badge, Card, ErrorBox, fmtDate, fmtMs, Skeleton, Spinner, statusTone } from "@/components/ui";
import { BreakdownChart } from "@/components/Charts";
import { Activity, Download, FileJson, FileText, Flag, Play, RotateCw } from "lucide-react";

const TERMINAL = ["COMPLETED", "FAILED", "CANCELLED"];

export default function ArenaPage() {
  const params = useParams();
  const id = String(params.id);
  const [comp, setComp] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch(`/api/v1/competitions/${id}`);
      setComp(d.competition);
      setEvents(d.competition.events || []);
      setError(null);
      return d.competition;
    } catch (e: any) {
      setError(e.message);
      return null;
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live updates: SSE first, polling fallback. Both read real ExecutionEvent rows.
  useEffect(() => {
    if (!comp || TERMINAL.includes(comp.status)) { setLive(false); return; }
    setLive(true);
    let es: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    try {
      es = new EventSource(`/api/v1/competitions/${id}/events?stream=1`);
      es.onmessage = () => { void load(); };
      es.onerror = () => {
        es?.close();
        if (!pollTimer) pollTimer = setInterval(() => { void load(); }, 2500);
      };
    } catch {
      pollTimer = setInterval(() => { void load(); }, 2500);
    }
    pollRef.current = pollTimer;
    return () => { es?.close(); if (pollTimer) clearInterval(pollTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp?.status, id]);

  async function start() {
    setBusy(true);
    try { await apiFetch(`/api/v1/competitions/${id}/start`, { method: "POST" }); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function cancel() {
    setBusy(true);
    try { await apiFetch(`/api/v1/competitions/${id}/cancel`, { method: "POST" }); await load(); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  if (error && !comp) return <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6"><ErrorBox message={error} /></div>;
  if (!comp) return <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6"><Skeleton rows={4} /></div>;

  const participants = comp.participants || [];
  const scored = participants.filter((p: any) => p.evaluation).sort((a: any, b: any) => b.evaluation.totalScore - a.evaluation.totalScore);
  const winner = scored[0];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{comp.name}</h1>
            <Badge tone={statusTone(comp.status)}>{comp.status}</Badge>
            {comp.source === "DEMONSTRATION" && <Badge tone="violet">DEMONSTRATION</Badge>}
            {comp.source === "OFFICIAL" && <Badge tone="ok">OFFICIAL</Badge>}
            {live && <Badge tone="accent"><Activity size={11} /> LIVE</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">
            {comp.benchmarkVersion.benchmark.name} v{comp.benchmarkVersion.version} · {comp.repository ? comp.repository.fullName : "bundled benchmark snapshot"} · runner: <span className="font-mono">{comp.runnerMode || "pending"}</span> · scoring {comp.scoringVersion}
          </p>
        </div>
        <div className="flex gap-2">
          {comp.status === "DRAFT" && (
            <button onClick={start} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50">
              <Play size={15} /> Start competition
            </button>
          )}
          {!TERMINAL.includes(comp.status) && comp.status !== "DRAFT" && (
            <button onClick={cancel} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-red-500/50 bg-red-500/10 px-4 py-2 text-sm font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50">
              <Flag size={15} /> Cancel
            </button>
          )}
          <button onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel2 px-3 py-2 text-sm hover:border-accent/60" aria-label="Refresh">
            <RotateCw size={15} />
          </button>
        </div>
      </div>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}
      {comp.error && <div className="mb-4"><ErrorBox message={`Competition error: ${comp.error}`} /></div>}

      {winner && comp.status === "COMPLETED" && (
        <Card className="mb-6 border-accent/40 bg-accent/5 p-4">
          <p className="text-sm">
            <span className="font-semibold">Winner: {winner.agent.name}</span>{" "}
            <span className="text-muted">— {winner.evaluation.totalScore.toFixed(1)}/100{winner.agent.isDemo ? " (demonstration agent)" : ""}. Decided by executed tests, listed below with full breakdowns.</span>
          </p>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          {participants.map((p: any) => (
            <ParticipantCard key={p.id} p={p} competitionId={id} />
          ))}
          {participants.length === 0 && <Card className="p-6 text-sm text-muted">No participants.</Card>}
        </div>

        <aside className="lg:col-span-2">
          <Card className="p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><Activity size={16} className="text-accent" /> Event timeline</h2>
            <p className="mb-3 text-xs text-muted">Every entry below is a persisted execution event from the real run — nothing is simulated.</p>
            <ol className="scroll-thin max-h-[560px] space-y-0 overflow-y-auto pr-1">
              {events.length === 0 && <li className="text-sm text-muted">No events yet.</li>}
              {events.map((e: any) => (
                <li key={e.id} className="relative border-l border-border pb-3 pl-4 last:pb-1">
                  <span className="absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full border border-border bg-panel2" />
                  <p className="font-mono text-[11px] text-accent">{e.type}</p>
                  <p className="text-sm">{e.message}</p>
                  <p className="text-[11px] text-muted">{fmtDate(e.createdAt)}{e.phase ? ` · ${e.phase}` : ""}</p>
                </li>
              ))}
            </ol>
          </Card>
          <Card className="mt-4 p-4 text-sm text-muted">
            <h2 className="mb-2 font-semibold text-text">About this run</h2>
            <ul className="space-y-1.5">
              <li>Started: {fmtDate(comp.startedAt)}</li>
              <li>Completed: {fmtDate(comp.completedAt)}</li>
              <li>Runner mode: <span className="font-mono">{comp.runnerMode || "—"}</span> {comp.runnerMode === "local" ? "(isolated local workspaces, not containers)" : ""}</li>
              <li>Benchmark: <Link className="text-accent hover:underline" href={`/benchmarks/${comp.benchmarkVersion.benchmark.slug}`}>{comp.benchmarkVersion.benchmark.slug}</Link></li>
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ParticipantCard({ p, competitionId }: { p: any; competitionId: string }) {
  const ev = p.evaluation;
  let breakdown: any = null;
  try { breakdown = ev ? JSON.parse(ev.breakdownJson) : null; } catch { breakdown = null; }
  const testCounts = (p.testResults || []).reduce((acc: any, t: any) => { acc[t.status] = (acc[t.status] || 0) + 1; return acc; }, {});
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">
            <Link href={`/agents/${p.agent.id}`} className="text-accent hover:underline">{p.agent.name}</Link>
            {p.agent.isDemo && <span className="ml-2"><Badge tone="violet">DEMO</Badge></span>}
          </p>
          <p className="text-xs text-muted">{p.agent.provider}{p.agent.model ? ` · ${p.agent.model}` : ""} · {p.agent.kind}</p>
        </div>
        <Badge tone={statusTone(p.status)}>{p.status}</Badge>
      </div>

      {p.patchSummary && <p className="mt-3 text-sm text-muted">{p.patchSummary}</p>}
      {p.failureReason && (
        <div className={`mt-3 rounded-lg border px-3 py-2 text-sm ${p.failureKind === "INFRA_ERROR" ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-red-500/40 bg-red-500/10 text-red-200"}`}>
          {p.failureKind === "INFRA_ERROR" ? "Infrastructure error — no score was fabricated for this participant. " : ""}
          {p.failureReason}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span>Duration: {fmtMs(p.durationMs)}</span>
        <span>Tokens: {p.tokenUsage ?? "n/a"}</span>
        <span>Cost: {p.costUsd === null || p.costUsd === undefined ? "n/a" : `$${p.costUsd}`}</span>
        {(p.testResults || []).length > 0 && <span>Tests: {testCounts.PASS || 0} passed / {testCounts.FAIL || 0} failed / {testCounts.ERROR || 0} errored</span>}
      </div>

      {ev && breakdown && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-3xl font-bold">
              {ev.totalScore.toFixed(1)}<span className="text-sm font-normal text-muted"> / 100</span>
            </p>
            <p className="mt-1 text-sm">
              {ev.passed ? <Badge tone="ok">ALL FUNCTIONAL TESTS PASS</Badge> : <Badge tone="warn">FUNCTIONAL TESTS INCOMPLETE</Badge>}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
              <Badge>Correctness {ev.correctness}/50</Badge>
              <Badge>Regression {ev.regression}/20</Badge>
              <Badge>Quality {ev.quality}/15</Badge>
              <Badge>Efficiency {ev.efficiency ?? "n/a"}/10</Badge>
              <Badge>Reliability {ev.reliability}/5</Badge>
            </div>
            {(breakdown.notes || []).map((n: string) => <p key={n} className="mt-2 text-xs text-muted">{n}</p>)}
          </div>
          <BreakdownChart breakdown={ev} />
        </div>
      )}

      {ev && breakdown?.qualityChecks && (
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Quality checks (15 pts)</p>
          <ul className="space-y-1 text-sm">
            {breakdown.qualityChecks.map((c: any) => (
              <li key={c.name} className="flex items-center gap-2">
                <span className={c.passed ? "text-emerald-300" : "text-red-300"}>{c.passed ? "✓" : "✗"}</span>
                <span className="font-mono text-xs">{c.name}</span>
                <span className="text-muted">— {c.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(p.testResults || []).length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium text-accent">Test results ({p.testResults.length})</summary>
          <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto pr-1 text-xs">
            {p.testResults.map((t: any) => (
              <li key={t.id} className="flex gap-2">
                <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                <span className="text-muted">[{t.kind}]</span>
                <span>{t.testName}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {p.status === "RUNNING" || p.status === "EVALUATING" ? (
        <div className="mt-3"><Spinner label={p.status === "RUNNING" ? "Agent executing in sandbox…" : "Evaluating patch with test suites…"} /></div>
      ) : null}

      {ev && (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
          <a href={`/api/v1/results/${p.id}/export?format=json`} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel2 px-3 py-1.5 text-xs font-medium hover:border-accent/60">
            <FileJson size={13} /> Export JSON
          </a>
          <a href={`/api/v1/results/${p.id}/export?format=md`} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel2 px-3 py-1.5 text-xs font-medium hover:border-accent/60">
            <FileText size={13} /> Export Markdown
          </a>
          <Link href={`/agents/${p.agent.id}`} className="text-xs text-muted underline-offset-2 hover:underline self-center">
            Agent profile (competition {competitionId.slice(0, 8)}…)
          </Link>
        </div>
      )}
    </Card>
  );
}
