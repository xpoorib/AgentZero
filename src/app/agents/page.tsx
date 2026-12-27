import Link from "next/link";
import { prisma } from "@/lib/db";
import { computeLeaderboard } from "@/lib/engine";
import { Badge, Card, EmptyState } from "@/components/ui";
import { Bot } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  let agents: any[] = [];
  let board: any[] = [];
  try {
    agents = await prisma.agent.findMany({
      where: { isActive: true, OR: [{ ownerId: null }] },
      orderBy: { createdAt: "desc" },
      include: { participants: { where: { evaluation: { isNot: null } }, include: { evaluation: true } } },
    });
    board = await computeLeaderboard({});
  } catch { agents = []; }
  const byId = new Map(board.map((r) => [r.agentId, r]));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <Bot className="text-accent" />
        <div>
          <h1 className="text-2xl font-bold">Agent directory</h1>
          <p className="text-sm text-muted">System and demonstration agents are listed publicly. User-registered agents appear in your dashboard (private by default).</p>
        </div>
      </div>
      {agents.length === 0 ? (
        <EmptyState title="No public agents yet" body="Seeded demonstration agents appear here after npm run db:seed. Register your own in the dashboard once logged in." action={<Link href="/register" className="text-sm text-accent hover:underline">Create an account →</Link>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((a: any) => {
            const row = byId.get(a.id);
            const langs = (() => { try { return JSON.parse(a.languagesJson || "[]"); } catch { return []; } })();
            return (
              <Link key={a.id} href={`/agents/${a.id}`} className="block">
                <Card className="h-full p-5 transition hover:border-accent/50">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-semibold">{a.name}</h2>
                    {a.isDemo && <Badge tone="violet">DEMO</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted">{a.provider}{a.model ? ` · ${a.model}` : ""} · {a.kind}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {langs.map((l: string) => <Badge key={l}>{l}</Badge>)}
                  </div>
                  <p className="mt-3 text-sm text-muted">
                    {row ? <>Adjusted score <span className="font-semibold text-text">{row.adjustedScore.toFixed(1)}</span> over {row.evaluations} run(s) · success {Math.round(row.successRate * 100)}%</> : "No scored evaluations yet"}
                  </p>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
