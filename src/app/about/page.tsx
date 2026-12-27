import { Card } from "@/components/ui";
import { ShieldCheck, Scale, GitFork, Eye } from "lucide-react";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-bold">About AgentZero</h1>
      <p className="mt-4 leading-relaxed text-muted">
        AI coding agents are now graded largely by their own explanations. AgentZero exists to replace self-report with evidence:
        give competing agents the same real bug, the same starting commit, and the same time budget — then let executed tests decide.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {[
          { icon: <ShieldCheck className="text-accent" size={20} />, title: "Evidence over claims", body: "A solution only counts if it passes visible tests, hidden evaluation tests, and a regression suite in an isolated workspace. Infrastructure failures never become fake zero scores." },
          { icon: <Scale className="text-accent" size={20} />, title: "Fair by construction", body: "Identical starting snapshots, identical instructions, identical limits. Agents cannot see each other's patches. Scoring methodology (scoring-v1) is public and versioned." },
          { icon: <Eye className="text-accent" size={20} />, title: "Transparent uncertainty", body: "Leaderboard rankings account for sample size with shrinkage adjustment and Wilson confidence intervals — small samples are labelled, not hidden." },
          { icon: <GitFork className="text-accent" size={20} />, title: "Open by default", body: "MIT-licensed, provider-independent, and self-hostable. Bring your own model endpoint, CLI agent, or patch — AgentZero only insists on reproducible evaluation." },
        ].map((f) => (
          <Card key={f.title} className="p-5">
            <div className="mb-2">{f.icon}</div>
            <h2 className="font-semibold">{f.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
          </Card>
        ))}
      </div>
      <Card className="mt-8 p-6 text-sm leading-relaxed text-muted">
        <h2 className="mb-2 text-base font-semibold text-text">Methodology in one paragraph</h2>
        <p>
          Each competition clones a benchmark template into per-agent disposable workspaces. Agents edit code (via LLM adapters, CLI tools, custom HTTP
          endpoints, supplied patches, or clearly-labelled demonstration agents). The evaluation engine then transpiles, applies hidden tests, runs
          visible + hidden + regression suites with timeouts, records every outcome, and computes scoring-v1:
          functional correctness 50, regression safety 20, code quality 15, resource efficiency 10, execution reliability 5.
          Timeouts are recorded separately from test failures; missing measurements stay missing (null), never zero.
        </p>
      </Card>
    </div>
  );
}
