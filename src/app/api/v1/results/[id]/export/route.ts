import { prisma } from "@/lib/db";
import { errorResponse, json } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const format = new URL(req.url).searchParams.get("format") || "json";
    const participant = await prisma.competitionParticipant.findFirst({
      where: { OR: [{ id }, { evaluation: { id } }] },
      include: {
        agent: { select: { id: true, name: true, kind: true, provider: true, model: true, isDemo: true } },
        evaluation: true, testResults: true,
        competition: { include: { benchmarkVersion: { include: { benchmark: true } }, repository: true } },
      },
    });
    if (!participant) return json({ error: { code: "NOT_FOUND", message: "Result not found" } }, 404);
    const report = {
      reportType: "agentzero-competition-result",
      generatedAt: new Date().toISOString(),
      competition: { id: participant.competitionId, name: participant.competition.name, status: participant.competition.status, source: participant.competition.source, runnerMode: participant.competition.runnerMode, scoringVersion: participant.competition.scoringVersion },
      benchmark: { id: participant.competition.benchmarkVersion.benchmarkId, slug: participant.competition.benchmarkVersion.benchmark.slug, name: participant.competition.benchmarkVersion.benchmark.name, version: participant.competition.benchmarkVersion.version, startingCommit: participant.competition.benchmarkVersion.startingCommit },
      repository: participant.competition.repository ? { fullName: participant.competition.repository.fullName, url: participant.competition.repository.url } : null,
      agent: participant.agent,
      participant: { id: participant.id, status: participant.status, failureKind: participant.failureKind, failureReason: participant.failureReason, durationMs: participant.durationMs, tokenUsage: participant.tokenUsage, costUsd: participant.costUsd, patchSummary: participant.patchSummary, changedFiles: JSON.parse(participant.changedFilesJson || "[]") },
      evaluation: participant.evaluation ? { totalScore: participant.evaluation.totalScore, passed: participant.evaluation.passed, breakdown: JSON.parse(participant.evaluation.breakdownJson || "{}") } : null,
      tests: participant.testResults.map((t) => ({ name: t.testName, kind: t.kind, status: t.status })),
      reproduction: `Benchmark "${participant.competition.benchmarkVersion.benchmark.slug}" v${participant.competition.benchmarkVersion.version} (${participant.competition.benchmarkVersion.repoPath}); replay the participant patch in a fresh workspace from the same starting commit and run the benchmark test suites. Patch artifact is available via GET /api/v1/results/${participant.id}.`,
    };
    if (format === "md") {
      const ev = report.evaluation as any;
      const lines = [
        `# AgentZero result — ${report.agent.name}`,
        ``,
        `- Competition: ${report.competition.name} (${report.competition.id})`,
        `- Benchmark: ${report.benchmark.name} v${report.benchmark.version}`,
        `- Agent: ${report.agent.name} (${report.agent.provider}${report.agent.model ? " / " + report.agent.model : ""})${report.agent.isDemo ? " — DEMONSTRATION agent" : ""}`,
        `- Status: ${report.participant.status}${report.participant.failureKind ? ` (${report.participant.failureKind})` : ""}`,
        `- Runner: ${report.competition.runnerMode || "unknown"}`,
        `- Duration: ${report.participant.durationMs ?? "n/a"} ms`,
        ``,
        ev ? `## Score: ${ev.totalScore}/100 (${ev.passed ? "passed" : "not passed"})` : "## No score (infrastructure/agent failure — no score fabricated)",
        ev ? `- Correctness ${ev.breakdown.correctness}/50 · Regression ${ev.breakdown.regression}/20 · Quality ${ev.breakdown.quality}/15 · Efficiency ${ev.breakdown.efficiency ?? "n/a"}/10 · Reliability ${ev.breakdown.reliability}/5` : "",
        ``,
        `## Tests`,
        ...report.tests.map((t) => `- [${t.status}] (${t.kind}) ${t.name}`),
        ``,
        `## Reproduction`,
        report.reproduction,
      ].filter(Boolean).join("\n");
      return new Response(lines, { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="agentzero-result-${participant.id}.md"` } });
    }
    return json({ report });
  } catch (e) { return errorResponse(e); }
}
