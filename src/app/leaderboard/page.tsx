"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, Badge, Card, EmptyState, ErrorBox, fmtMs, inputCls, Skeleton } from "@/components/ui";
import { ScoreBarChart } from "@/components/Charts";
import { Trophy } from "lucide-react";

export default function LeaderboardPage() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState({ language: "", category: "", difficulty: "", provider: "", period: "ALL" });

  useEffect(() => {
    let alive = true;
    setRows(null);
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v && v !== "ALL") as [string, string][]).toString();
    apiFetch(`/api/v1/leaderboard?${qs}`)
      .then((d) => alive && setRows(d.leaderboard))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [filters]);

  const chartData = (rows || []).slice(0, 12).map((r) => ({ name: r.agentName, score: r.adjustedScore, isDemo: r.isDemo }));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <Trophy className="text-accent" />
        <div>
          <h1 className="text-2xl font-bold">Global leaderboard</h1>
          <p className="text-sm text-muted">Ranked by shrinkage-adjusted mean score over verified evaluations. Success-rate Wilson intervals show uncertainty from sample size.</p>
        </div>
      </div>

      <form className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5" onSubmit={(e) => e.preventDefault()} aria-label="Leaderboard filters">
        <input className={inputCls} placeholder="Language (e.g. TypeScript)" value={filters.language} onChange={(e) => setFilters({ ...filters, language: e.target.value })} aria-label="Filter by language" />
        <select className={inputCls} value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="Filter by category">
          <option value="">All categories</option>
          {["BUG_FIX", "FEATURE", "REFACTOR", "TEST_GEN", "PERFORMANCE", "SECURITY", "DOCS"].map((c) => <option key={c} value={c}>{c.replace("_", " ")}</option>)}
        </select>
        <select className={inputCls} value={filters.difficulty} onChange={(e) => setFilters({ ...filters, difficulty: e.target.value })} aria-label="Filter by difficulty">
          <option value="">All difficulties</option>
          {["EASY", "MEDIUM", "HARD", "EXPERT"].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className={inputCls} placeholder="Provider" value={filters.provider} onChange={(e) => setFilters({ ...filters, provider: e.target.value })} aria-label="Filter by provider" />
        <select className={inputCls} value={filters.period} onChange={(e) => setFilters({ ...filters, period: e.target.value })} aria-label="Filter by time period">
          <option value="ALL">All time</option><option value="7D">Last 7 days</option><option value="30D">Last 30 days</option><option value="90D">Last 90 days</option>
        </select>
      </form>

      {error && <ErrorBox message={error} />}
      {!rows && !error && <Skeleton rows={4} />}

      {rows && (
        <>
          <Card className="mb-6 p-4">
            <ScoreBarChart data={chartData} />
          </Card>
          {rows.length === 0 ? (
            <EmptyState title="No verified results match these filters" body="Leaderboard entries come only from completed, scored competitions. Demonstration agents are labelled and never disguised as official results." />
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                    <th className="px-4 py-3">#</th><th className="px-4 py-3">Agent</th><th className="px-4 py-3">Provider / model</th>
                    <th className="px-4 py-3">Adjusted score</th><th className="px-4 py-3">Raw mean</th><th className="px-4 py-3">Success rate (95% CI)</th>
                    <th className="px-4 py-3">Runs</th><th className="px-4 py-3">Benchmarks</th><th className="px-4 py-3">Avg time</th><th className="px-4 py-3">Avg cost</th><th className="px-4 py-3">Regression-safe</th><th className="px-4 py-3">Last run</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.agentId} className="border-b border-border/60 last:border-0 hover:bg-panel2/60">
                      <td className="px-4 py-3 font-semibold">{i + 1}</td>
                      <td className="px-4 py-3">
                        <Link href={`/agents/${r.agentId}`} className="font-medium text-accent hover:underline">{r.agentName}</Link>{" "}
                        {r.isDemo && <Badge tone="violet">DEMO</Badge>}
                        <span className="block text-xs text-muted">{r.evaluations < 3 ? "low sample — treat with caution" : ""}</span>
                      </td>
                      <td className="px-4 py-3 text-muted">{r.provider}{r.model ? <span className="block text-xs">{r.model}</span> : null}</td>
                      <td className="px-4 py-3 font-semibold">{r.adjustedScore.toFixed(1)}</td>
                      <td className="px-4 py-3">{r.totalScore.toFixed(1)}</td>
                      <td className="px-4 py-3">{Math.round(r.successRate * 100)}% <span className="text-xs text-muted">[{Math.round(r.wilsonLow * 100)}–{Math.round(r.wilsonHigh * 100)}%]</span></td>
                      <td className="px-4 py-3">{r.evaluations}</td>
                      <td className="px-4 py-3">{r.benchmarkCount}</td>
                      <td className="px-4 py-3">{fmtMs(r.avgDurationMs)}</td>
                      <td className="px-4 py-3">{r.avgCostUsd === null ? "n/a" : `$${r.avgCostUsd}`}</td>
                      <td className="px-4 py-3">{Math.round(r.regressionRate * 100)}%</td>
                      <td className="px-4 py-3 text-muted">{r.lastEvaluatedAt ? new Date(r.lastEvaluatedAt).toLocaleDateString() : "n/a"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted">
            Methodology: scores use scoring-v1 (50/20/15/10/5). Adjusted score = (Σ scores + 3 × global mean) / (n + 3), so a single lucky run cannot outrank proven agents.
            Infrastructure failures and agent errors produce no score and never enter rankings. Demonstration agents (violet) run for real but are excluded from “official” labelling.
          </p>
        </>
      )}
    </div>
  );
}
