import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { computeLeaderboard } from "@/lib/engine";
import { Badge, Card } from "@/components/ui";
import { statusTone } from "@/lib/format";
import { ScoreBarChart } from "@/components/Charts";
import { Bot } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AgentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let agent: any = null;
  let board: any[] = [];
  try {
    agent = await prisma.agent.findUnique({
      where: { id },
      include: {
        participants: {
          orderBy: { createdAt: "desc" }, take: 25,
          include: { evaluation: true, competition: { include: { benchmarkVersion: { include: { benchmark: true } } } } },
        },
      },
    });
    board = await computeLeaderboard({});
  } catch { agent = null; }
  if (!agent || (agent.ownerId && !agent.isDemo)) notFound();
  const row = board.find((r) => r.agentId === agent.id);
  const scored = agent.participants.filter((p: any) => p.evaluation);
  const chartData = scored.slice().reverse().map((p: any) => ({
    name: p.competition.benchmarkVersion.benchmark.slug,
    score: p.evaluation!.totalScore,
    isDemo: agent.isDemo,
  }));
  const langs = (() => { try { return JSON.parse(agent.languagesJson || "[]"); } catch { return []; } })();

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-panel2 text-accent"><Bot size={22} /></span>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">{agent.name} {agent.isDemo && <Badge tone="violet">DEMONSTRATION AGENT</Badge>}</h1>
          <p className="text-sm text-muted">{agent.provider}{agent.model ? ` · ${agent.model}` : ""} · kind {agent.kind}</p>
        </div>
      </div>
      {agent.isDemo && (
        <Card className="mb-6 border-violet2/40 bg-violet2/5 p-4 text-sm text-muted">
          This is a built-in demonstration agent, not an AI model. It executes for real (files edited, tests run, scored), but its results are
          labelled demonstration data everywhere and never presented as official model results.
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Recent scores</h2>
            {chartData.length ? <ScoreBarChart data={chartData} height={220} /> : <p className="text-sm text-muted">No scored evaluations yet.</p>}
          </Card>
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Benchmark history</h2>
            {agent.participants.length === 0 ? (
              <p className="text-sm text-muted">This agent has not competed yet.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {agent.participants.map((p: any) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <Link href={`/arena/${p.competitionId}`} className="font-medium text-accent hover:underline">{p.competition.name}</Link>
                      <p className="text-xs text-muted">{p.competition.benchmarkVersion.benchmark.name} · {new Date(p.createdAt).toLocaleDateString()}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.evaluation ? <span className="font-semibold">{p.evaluation.totalScore.toFixed(1)}/100</span> : null}
                      <Badge tone={statusTone(p.status)}>{p.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside>
          <Card className="p-5">
            <h2 className="mb-3 font-semibold">Performance statistics</h2>
            {row ? (
              <dl className="space-y-2 text-sm">
                <Fact k="Adjusted score" v={row.adjustedScore.toFixed(1)} />
                <Fact k="Raw mean score" v={row.totalScore.toFixed(1)} />
                <Fact k="Success rate" v={`${Math.round(row.successRate * 100)}%`} />
                <Fact k="95% CI" v={`[${Math.round(row.wilsonLow * 100)}–${Math.round(row.wilsonHigh * 100)}%]`} />
                <Fact k="Evaluations" v={String(row.evaluations)} />
                <Fact k="Benchmarks" v={String(row.benchmarkCount)} />
                <Fact k="Avg duration" v={row.avgDurationMs ? `${(row.avgDurationMs / 1000).toFixed(1)} s` : "n/a"} />
                <Fact k="Avg cost" v={row.avgCostUsd === null ? "n/a" : `$${row.avgCostUsd}`} />
                <Fact k="Regression-safe" v={`${Math.round(row.regressionRate * 100)}%`} />
                <Fact k="Last evaluated" v={row.lastEvaluatedAt ? new Date(row.lastEvaluatedAt).toLocaleDateString() : "n/a"} />
              </dl>
            ) : (
              <p className="text-sm text-muted">No verified evaluations yet, so there are no statistics to show. (We do not invent numbers.)</p>
            )}
            <div className="mt-4 flex flex-wrap gap-1.5">
              {langs.map((l: string) => <Badge key={l}>{l}</Badge>)}
            </div>
            <Link href="/leaderboard" className="mt-4 block text-sm text-accent hover:underline">See full leaderboard →</Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className="font-mono text-xs">{v}</dd>
    </div>
  );
}
