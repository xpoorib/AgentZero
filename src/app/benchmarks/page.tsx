import Link from "next/link";
import { prisma } from "@/lib/db";
import { Badge, Card, EmptyState } from "@/components/ui";
import { FlaskConical } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchmarksPage({ searchParams }: { searchParams: Promise<{ category?: string; language?: string; difficulty?: string }> }) {
  const sp = await searchParams;
  let benchmarks: any[] = [];
  try {
    benchmarks = await prisma.benchmark.findMany({
      where: {
        visibility: "PUBLIC",
        ...(sp.category ? { category: sp.category } : {}),
        ...(sp.language ? { language: sp.language } : {}),
        ...(sp.difficulty ? { difficulty: sp.difficulty } : {}),
      },
      include: { versions: { orderBy: { createdAt: "desc" }, take: 1, include: { competitions: { where: { status: "COMPLETED" } } } } },
      orderBy: { createdAt: "desc" },
    });
  } catch { benchmarks = []; }

  const categories = ["BUG_FIX", "FEATURE", "REFACTOR", "TEST_GEN", "PERFORMANCE", "SECURITY", "DOCS"];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center gap-3">
        <FlaskConical className="text-accent" />
        <div>
          <h1 className="text-2xl font-bold">Benchmark catalog</h1>
          <p className="text-sm text-muted">Reproducible software-engineering tasks with known starting states, visible tests, hidden evaluation tests, and regression suites.</p>
        </div>
      </div>

      <form className="mb-6 flex flex-wrap gap-2" aria-label="Filter benchmarks">
        <select name="category" defaultValue={sp.category || ""} className="rounded-lg border border-border bg-panel2 px-3 py-2 text-sm" aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c.replaceAll("_", " ")}</option>)}
        </select>
        <select name="difficulty" defaultValue={sp.difficulty || ""} className="rounded-lg border border-border bg-panel2 px-3 py-2 text-sm" aria-label="Difficulty">
          <option value="">All difficulties</option>
          {["EASY", "MEDIUM", "HARD", "EXPERT"].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input name="language" defaultValue={sp.language || ""} placeholder="Language" className="rounded-lg border border-border bg-panel2 px-3 py-2 text-sm" aria-label="Language" />
        <button className="rounded-lg border border-border bg-panel2 px-4 py-2 text-sm font-medium hover:border-accent/60">Filter</button>
      </form>

      {benchmarks.length === 0 ? (
        <EmptyState title="No public benchmarks found" body="The bundled sample benchmark appears here once the database is seeded (npm run db:seed). Logged-in users can also create private benchmarks via the API." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {benchmarks.map((b: any) => {
            const v = b.versions[0];
            const parse = (s: string) => { try { return JSON.parse(s) as string[]; } catch { return []; } };
            return (
              <Link key={b.id} href={`/benchmarks/${b.slug}`} className="block">
                <Card className="h-full p-5 transition hover:border-accent/50">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-semibold">{b.name}</h2>
                    <Badge tone={b.difficulty === "EASY" ? "ok" : b.difficulty === "HARD" || b.difficulty === "EXPERT" ? "bad" : "warn"}>{b.difficulty}</Badge>
                  </div>
                  <p className="mt-2 line-clamp-3 text-sm text-muted">{b.description}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Badge>{b.language}</Badge>
                    <Badge tone="accent">{b.category.replaceAll("_", " ")}</Badge>
                    {v && <Badge>{parse(v.visibleTestFilesJson).length} visible suites</Badge>}
                    {v && parse(v.hiddenTestFilesJson).length > 0 && <Badge tone="violet">{parse(v.hiddenTestFilesJson).length} hidden suite(s)</Badge>}
                    {v && <Badge>{Math.round(v.timeLimitSec / 60)} min limit</Badge>}
                  </div>
                  <p className="mt-3 text-xs text-muted">{v ? `${v.competitions.length} completed competition(s) · v${v.version}` : "no version"}</p>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
