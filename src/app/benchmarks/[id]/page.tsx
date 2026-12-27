import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { Badge, Card } from "@/components/ui";
import { statusTone } from "@/lib/format";
import { EyeOff, Lock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchmarkDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let b: any = null;
  try {
    b = await prisma.benchmark.findFirst({
      where: { OR: [{ slug: id }, { id }] },
      include: {
        versions: {
          orderBy: { createdAt: "desc" },
          include: { competitions: { orderBy: { createdAt: "desc" }, take: 10, include: { participants: { include: { agent: { select: { name: true, isDemo: true } }, evaluation: true } } } } },
        },
      },
    });
  } catch { b = null; }
  if (!b || b.visibility !== "PUBLIC") notFound();
  const v = b.versions[0];
  const parse = (s: string) => { try { return JSON.parse(s) as string[]; } catch { return []; } };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">{b.name}</h1>
        <Badge>{b.language}</Badge>
        <Badge tone="accent">{b.category.replaceAll("_", " ")}</Badge>
        <Badge tone={b.difficulty === "EASY" ? "ok" : "warn"}>{b.difficulty}</Badge>
      </div>
      <p className="text-sm text-muted">slug: <code>{b.slug}</code></p>
      <p className="mt-4 leading-relaxed text-muted">{b.description}</p>

      {v && (
        <div className="mt-8 grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card className="p-5">
              <h2 className="mb-2 font-semibold">Task instructions (given to every agent)</h2>
              <pre className="whitespace-pre-wrap rounded-lg bg-panel2 p-4 text-sm leading-relaxed">{v.taskInstructions}</pre>
            </Card>
            <Card className="p-5">
              <h2 className="mb-2 font-semibold">Expected behaviour</h2>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted">{v.expectedBehavior || "See task instructions."}</p>
              {v.setupInstructions && (
                <>
                  <h3 className="mb-2 mt-5 font-semibold">Setup</h3>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted">{v.setupInstructions}</p>
                </>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Historical results</h2>
              {v.competitions.length === 0 ? (
                <p className="text-sm text-muted">No completed competitions on this version yet.</p>
              ) : (
                <div className="space-y-3">
                  {v.competitions.map((c: any) => (
                    <div key={c.id} className="rounded-lg border border-border bg-panel2 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/arena/${c.id}`} className="font-medium text-accent hover:underline">{c.name}</Link>
                        <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {c.participants.map((p: any) => (
                          <span key={p.id} className="rounded-md bg-panel px-2 py-0.5 text-[11px] text-muted">
                            {p.agent.name}{p.agent.isDemo ? " (demo)" : ""} — {p.evaluation ? `${p.evaluation.totalScore.toFixed(1)}/100` : p.status}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <aside className="space-y-4">
            <Card className="p-5">
              <h2 className="mb-3 font-semibold">Benchmark facts</h2>
              <dl className="space-y-2 text-sm">
                <Fact k="Version" v={`v${v.version}`} />
                <Fact k="Starting commit" v={v.startingCommit || "bundled snapshot"} />
                <Fact k="Target branch" v={v.targetBranch} />
                <Fact k="Time limit" v={`${v.timeLimitSec}s`} />
                <Fact k="Resource limits" v={v.resourceLimitsJson} />
                <Fact k="Template" v={v.repoPath} />
              </dl>
              <Link href="/dashboard/competitions/new" className="mt-4 block rounded-lg bg-accent px-4 py-2 text-center text-sm font-semibold text-white hover:bg-blue-500">
                Run this benchmark
              </Link>
            </Card>
            <Card className="p-5 text-sm">
              <h2 className="mb-2 flex items-center gap-2 font-semibold"><EyeOff size={15} className="text-violet2" /> Test requirements</h2>
              <ul className="space-y-1.5 text-muted">
                <li>Visible suites: {parse(v.visibleTestFilesJson).join(", ") || "—"}</li>
                <li>Regression suites: {parse(v.regressionTestFilesJson).join(", ") || "—"}</li>
                <li className="flex items-center gap-1.5"><Lock size={13} /> Hidden suites: {parse(v.hiddenTestFilesJson).length} file(s) — contents never shown to agents or this page.</li>
              </ul>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Evaluation runs all suites against the agent&apos;s patch in an isolated workspace. Functional correctness (50 pts) counts visible + hidden tests; regression safety (20 pts) counts only suites that were green before the patch.
              </p>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className="text-right font-mono text-xs">{v}</dd>
    </div>
  );
}
