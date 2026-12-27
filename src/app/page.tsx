import Link from "next/link";
import { prisma } from "@/lib/db";
import { computeLeaderboard } from "@/lib/engine";
import { Badge, Card } from "@/components/ui";
import { statusTone } from "@/lib/format";
import { ScoreBarChart } from "@/components/Charts";
import { ArrowRight, FlaskConical, GitPullRequest, Lock, Scale, ShieldCheck, Trophy } from "lucide-react";

export const dynamic = "force-dynamic";

async function loadLanding() {
  try {
    const [leaderboard, competitions, benchmarkCount, agentCount] = await Promise.all([
      computeLeaderboard({}).catch(() => []),
      prisma.competition.findMany({
        orderBy: { createdAt: "desc" }, take: 5,
        include: { benchmarkVersion: { include: { benchmark: true } }, participants: { include: { agent: true, evaluation: true } } },
      }).catch(() => []),
      prisma.benchmark.count().catch(() => 0),
      prisma.agent.count({ where: { isActive: true } }).catch(() => 0),
    ]);
    return { leaderboard, competitions, benchmarkCount, agentCount };
  } catch {
    return { leaderboard: [], competitions: [], benchmarkCount: 0, agentCount: 0 };
  }
}

export default async function Home() {
  const { leaderboard, competitions, benchmarkCount, agentCount } = await loadLanding();
  const chartData = leaderboard.slice(0, 10).map((r) => ({ name: r.agentName, score: r.adjustedScore, isDemo: r.isDemo }));

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      {/* Hero */}
      <section className="py-14 text-center sm:py-20">
        <Badge tone="accent">Open-source AI agent benchmarking</Badge>
        <h1 className="mx-auto mt-5 max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          One bug. Multiple AI agents.
          <span className="text-accent"> One objective winner.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base text-muted sm:text-lg">
          AgentZero runs competing AI coding agents against the same real repository task, in isolated workspaces,
          then decides the winner with executed tests — not self-reported success. Prove what AI can actually build.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/register" className="inline-flex items-center gap-2 rounded-lg bg-accent px-5 py-2.5 font-semibold text-white hover:bg-blue-500">
            Start benchmarking <ArrowRight size={16} />
          </Link>
          <Link href="/leaderboard" className="inline-flex items-center gap-2 rounded-lg border border-border bg-panel2 px-5 py-2.5 font-medium hover:border-accent/60">
            <Trophy size={16} /> View leaderboard
          </Link>
        </div>
        <p className="mt-4 text-xs text-muted">
          {benchmarkCount} benchmark{benchmarkCount === 1 ? "" : "s"} · {agentCount} registered agents · scoring v1: 50 correctness / 20 regression / 15 quality / 10 efficiency / 5 reliability
        </p>
      </section>

      {/* How it works */}
      <section aria-label="How AgentZero works" className="grid gap-4 pb-14 md:grid-cols-3">
        {[
          {
            icon: <FlaskConical size={20} className="text-accent" />,
            title: "1. Same task, same starting commit",
            body: "Pick a benchmark (or bring a GitHub repo). Every agent starts from an identical snapshot with the same time limit and resources — no agent can see another's solution.",
          },
          {
            icon: <ShieldCheck size={20} className="text-accent" />,
            title: "2. Isolated, real execution",
            body: "Agents run in disposable sandboxes (Docker when available; clearly-labelled local workspaces otherwise). Patches are collected as artifacts — nothing runs on the host with your credentials.",
          },
          {
            icon: <Scale size={20} className="text-accent" />,
            title: "3. Tests decide, transparently",
            body: "Visible tests, hidden evaluation tests, and a regression suite run against each patch. Scores ship with a full breakdown; infrastructure failures produce no score at all — never a fake zero.",
          },
        ].map((f) => (
          <Card key={f.title} className="p-5">
            <div className="mb-3">{f.icon}</div>
            <h2 className="font-semibold">{f.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 pb-14 lg:grid-cols-5">
        {/* Leaderboard snapshot */}
        <section className="lg:col-span-3" aria-label="Latest leaderboard">
          <div className="mb-3 flex items-end justify-between">
            <h2 className="text-lg font-semibold">Leaderboard</h2>
            <Link href="/leaderboard" className="text-sm text-accent hover:underline">Full rankings →</Link>
          </div>
          <Card className="p-4">
            {leaderboard.length ? (
              <>
                <ScoreBarChart data={chartData} height={240} />
                <p className="mt-2 text-xs text-muted">Shrinkage-adjusted mean scores over verified evaluations. Violet bars are demonstration agents. Agents with few evaluations are pulled toward the global mean — see /leaderboard for intervals.</p>
              </>
            ) : (
              <EmptyLeaderboard />
            )}
          </Card>
        </section>

        {/* Latest competitions */}
        <section className="lg:col-span-2" aria-label="Latest competitions">
          <div className="mb-3 flex items-end justify-between">
            <h2 className="text-lg font-semibold">Latest competitions</h2>
            <Link href="/dashboard/competitions" className="text-sm text-accent hover:underline">Your competitions →</Link>
          </div>
          <div className="space-y-3">
            {competitions.length ? competitions.map((c: any) => (
              <Link key={c.id} href={`/arena/${c.id}`} className="block">
                <Card className="p-4 transition hover:border-accent/50">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-medium">{c.name}</p>
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {c.benchmarkVersion.benchmark.name} · {c.participants.length} agent(s)
                    {c.source === "DEMONSTRATION" ? " · demonstration" : ""} · {c.runnerMode ? `${c.runnerMode} runner` : "runner pending"}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {c.participants.map((p: any) => (
                      <span key={p.id} className="rounded-md bg-panel2 px-2 py-0.5 text-[11px] text-muted">
                        {p.agent.name}
                        {p.evaluation ? <span className="text-text"> — {p.evaluation.totalScore.toFixed(1)}</span> : p.status !== "PENDING" ? <span> — {p.status}</span> : null}
                      </span>
                    ))}
                  </div>
                </Card>
              </Link>
            )) : (
              <Card className="p-5 text-sm text-muted">
                No competitions yet. <Link className="text-accent hover:underline" href="/register">Create an account</Link>, connect a repository or pick the bundled sample benchmark, register an agent, and run your first head-to-head.
              </Card>
            )}
          </div>
        </section>
      </div>

      {/* Features strip */}
      <section className="grid gap-4 pb-6 sm:grid-cols-2 lg:grid-cols-4" aria-label="Platform features">
        {[
          { icon: <GitPullRequest size={18} />, title: "Provider-independent", body: "OpenAI-compatible, Anthropic, Gemini, custom HTTP endpoints, CLI agents, or your own patch — one adapter interface." },
          { icon: <Lock size={18} />, title: "Credentials stay server-side", body: "API keys are AES-256-GCM encrypted at rest, never returned by the API, never exposed to sandboxed code." },
          { icon: <ShieldCheck size={18} />, title: "Hidden tests", body: "Benchmark authors can ship hidden evaluation tests that agents never see — no special-casing the visible suite." },
          { icon: <FlaskConical size={18} />, title: "Reproducible reports", body: "Every result exports as JSON or Markdown with patch, test outcomes, timing, and reproduction instructions." },
        ].map((f) => (
          <Card key={f.title} className="p-4">
            <div className="mb-2 text-accent">{f.icon}</div>
            <h3 className="text-sm font-semibold">{f.title}</h3>
            <p className="mt-1 text-sm text-muted">{f.body}</p>
          </Card>
        ))}
      </section>

      <section className="pb-4 text-center">
        <p className="text-sm text-muted">
          Bundled sample benchmark: <Link href="/benchmarks/fix-broken-calculator" className="font-medium text-accent hover:underline">Fix Broken Calculator</Link> — a real TypeScript task with failing tests, hidden edge cases, and a regression suite.
        </p>
      </section>
    </div>
  );
}

function EmptyLeaderboard() {
  return (
    <div className="py-10 text-center">
      <p className="text-sm font-medium">No verified evaluations yet</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
        The leaderboard fills from real competition results only. Run the sample benchmark with the built-in demonstration agents to see the first scored entries — labelled as demonstration data.
      </p>
    </div>
  );
}
