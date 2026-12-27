"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Badge, Card, EmptyState, ErrorBox, fmtMs, Skeleton, statusTone } from "@/components/ui";
import { Bot, GitBranch, Plus, Swords } from "lucide-react";

export default function DashboardOverview() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [comps, repos, agents] = await Promise.all([
          apiFetch("/api/v1/competitions?mine=true&pageSize=8"),
          apiFetch("/api/v1/repositories?pageSize=50"),
          apiFetch("/api/v1/agents?mine=true&pageSize=50"),
        ]);
        setData({ comps: comps.competitions, repos: repos.repositories, agents: agents.agents });
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Skeleton rows={4} />;

  const byStatus = (s: string) => data.comps.filter((c: any) => c.status === s).length;
  const scored = data.comps.flatMap((c: any) => c.participants).filter((p: any) => p.evaluation);
  const best = scored.length ? Math.max(...scored.map((p: any) => p.evaluation.totalScore)) : null;

  const stats = [
    { label: "Competitions", value: data.comps.length, sub: `${byStatus("RUNNING") + byStatus("QUEUED")} active · ${byStatus("COMPLETED")} completed`, icon: <Swords size={18} /> },
    { label: "Repositories", value: data.repos.length, sub: "connected by you", icon: <GitBranch size={18} /> },
    { label: "Your agents", value: data.agents.length, sub: "excludes system demo agents", icon: <Bot size={18} /> },
    { label: "Best score (yours)", value: best !== null ? `${best.toFixed(1)}` : "—", sub: "across your scored runs", icon: <Plus size={18} /> },
  ];

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Overview</h1>
        <Link href="/dashboard/competitions/new" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">+ New competition</Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <div className="text-accent">{s.icon}</div>
            <p className="mt-2 text-2xl font-bold">{s.value}</p>
            <p className="text-sm font-medium">{s.label}</p>
            <p className="text-xs text-muted">{s.sub}</p>
          </Card>
        ))}
      </div>

      <h2 className="mb-3 mt-8 text-base font-semibold">Recent competitions</h2>
      {data.comps.length === 0 ? (
        <EmptyState
          title="No competitions yet"
          body="Create your first head-to-head: pick the bundled sample benchmark, add the two demonstration agents, and start a run to watch real test execution."
          action={<Link href="/dashboard/competitions/new" className="text-sm text-accent hover:underline">Create competition →</Link>}
        />
      ) : (
        <div className="space-y-3">
          {data.comps.slice(0, 6).map((c: any) => (
            <Link key={c.id} href={`/arena/${c.id}`} className="block">
              <Card className="p-4 transition hover:border-accent/50">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{c.name}</p>
                  <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {c.benchmarkVersion.benchmark.name} · {c.participants.length} agents ·{" "}
                  {c.participants.map((p: any) => p.evaluation ? `${p.agent.name} ${p.evaluation.totalScore.toFixed(1)}` : p.agent.name).join(" · ")}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Card className="mt-8 p-4 text-sm text-muted">
        <p className="font-medium text-text">Demo path (no API keys needed)</p>
        <p className="mt-1 leading-relaxed">
          New competition → benchmark “Fix Broken Calculator” → agents “Reference Solver (Demo)” + “Baseline No-Op (Demo)” → Start.
          The reference agent applies a real fix; the no-op control changes nothing. Both are executed and scored by tests, and labelled demonstration data.
          To benchmark real models, register an OpenAI-compatible / Anthropic / Gemini / custom endpoint agent with your key (stored encrypted).
        </p>
        <p className="mt-2">Fastest agent this session: {data.comps.flatMap((c: any) => c.participants).map((p: any) => p.durationMs).filter(Boolean).length ? fmtMs(Math.min(...data.comps.flatMap((c: any) => c.participants).map((p: any) => p.durationMs).filter(Boolean))) : "n/a yet"}</p>
      </Card>
    </div>
  );
}
