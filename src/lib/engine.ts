import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "./db";
import { decryptSecret } from "./crypto";
import {
  changedFiles, createWorkspace, destroyWorkspace, resolveRunnerMode, resolveTemplateDir,
  runTestFile, snapshotWorkspace, transpileTypeScript, type RawTestResult, type RunnerMode,
} from "./runner";
import { adapterForKind, collectAgentFiles } from "./agents";
import { computeScore, type QualityCheck, type TestOutcome } from "./scoring";
import { assertCompetitionTransition } from "./validation";
import { betaAllowsLocalRunner } from "./beta";
import { logError, logInfo, logWarn } from "./log";

const running = new Set<string>();

export async function emitEvent(
  competitionId: string,
  participantId: string | null,
  type: string,
  phase: string | null,
  message: string,
  metadata: Record<string, unknown> = {}
) {
  await prisma.executionEvent.create({
    data: { competitionId, participantId, type, phase, message, metadataJson: JSON.stringify(metadata) },
  });
}

async function setCompetitionStatus(id: string, to: string) {
  const comp = await prisma.competition.findUniqueOrThrow({ where: { id } });
  assertCompetitionTransition(comp.status, to);
  await prisma.competition.update({
    where: { id },
    data: {
      status: to,
      ...(to === "PREPARING" ? { startedAt: comp.startedAt ?? new Date() } : {}),
      ...(to === "COMPLETED" || to === "FAILED" ? { completedAt: new Date() } : {}),
    },
  });
}

/** Configurable execution limits (env, clamped): per-process concurrency and job lease. */
export function maxConcurrentCompetitions(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.AGENTZERO_MAX_CONCURRENT_COMPETITIONS);
  return Number.isFinite(n) && n > 0 ? Math.min(16, Math.max(1, Math.floor(n))) : 2;
}
export function jobLeaseMs(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.AGENTZERO_JOB_LEASE_MS);
  return Number.isFinite(n) && n > 0 ? Math.min(2 * 60 * 60_000, Math.max(60_000, Math.floor(n))) : 20 * 60_000;
}
export const JOB_LEASE_MS = 20 * 60_000;

export async function processQueue(): Promise<void> {
  const recovery = await recoverAbandonedJobs().catch((e) => {
    logError("jobs.recovery_failed", { error: e });
    return { recovered: 0 };
  });
  if (recovery.recovered > 0) logWarn("jobs.recovered_abandoned", { count: recovery.recovered });
  const maxConcurrent = maxConcurrentCompetitions();
  if (running.size >= maxConcurrent) return;
  const queued = await prisma.competition.findMany({
    where: { status: "QUEUED" },
    orderBy: { createdAt: "asc" },
    take: 5,
  });
  for (const comp of queued) {
    if (running.has(comp.id)) continue;
    if (running.size >= maxConcurrent) break;
    running.add(comp.id);
    logInfo("competition.started", { competitionId: comp.id });
    // Fire-and-forget per competition; the caller (API) returns immediately.
    processCompetition(comp.id)
      .catch(async (err) => {
        logError("competition.failed", { competitionId: comp.id, error: err });
        await prisma.competition.update({ where: { id: comp.id }, data: { status: "FAILED", error: String(err?.message || err).slice(0, 2000) } }).catch(() => undefined);
      })
      .finally(() => running.delete(comp.id));
  }
}

/**
 * Operational queue visibility for readiness/admin endpoints: per-process
 * concurrency, competition/job counts by status, expired-lease count.
 * Aggregate numbers only — no ids, names, or infrastructure details.
 */
export async function getQueueStatus(now: Date = new Date()) {
  const lease = jobLeaseMs();
  const staleBefore = new Date(now.getTime() - lease);
  const [jobGroups, compGroups, expiredLeases] = await Promise.all([
    prisma.executionJob.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.competition.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.executionJob.count({ where: { status: "RUNNING", lockedAt: { lt: staleBefore } } }),
  ]);
  const jobs: Record<string, number> = {};
  for (const g of jobGroups) jobs[g.status] = g._count._all;
  const competitions: Record<string, number> = {};
  for (const g of compGroups) competitions[g.status] = g._count._all;
  const maxConcurrent = maxConcurrentCompetitions();
  return {
    perProcess: {
      runningCompetitions: running.size,
      maxConcurrentCompetitions: maxConcurrent,
      accepting: running.size < maxConcurrent,
    },
    competitions,
    jobs,
    expiredLeases,
    failedJobs: jobs.FAILED ?? 0,
    leaseMs: lease,
    timestamp: now.toISOString(),
  };
}

function qualityChecks(
  before: Map<string, { hash: string; content: string }>,
  after: Map<string, { hash: string; content: string }>,
  changed: string[]
): QualityCheck[] {
  const checks: QualityCheck[] = [];
  const testTouched = changed.filter((p) => p.startsWith("tests/"));
  checks.push({
    name: "tests_untouched",
    passed: testTouched.length === 0,
    detail: testTouched.length ? `Agent modified test files: ${testTouched.join(", ")}` : "Agent did not modify any test files",
  });
  const outsideSrc = changed.filter((p) => !p.startsWith("src/") && p !== ".agentzero.patch");
  // .mjs transpilation artifacts and git internals are runner byproducts.
  const meaningfulOutside = outsideSrc.filter((p) => !p.endsWith(".mjs") && !p.startsWith(".git/"));
  checks.push({
    name: "changes_confined_to_src",
    passed: meaningfulOutside.length === 0,
    detail: meaningfulOutside.length ? `Changes outside src/: ${meaningfulOutside.join(", ")}` : "All changes confined to src/",
  });
  let debugFound = false;
  let forbiddenFound = false;
  let totalBytes = 0;
  for (const p of changed) {
    if (!p.startsWith("src/") || p.endsWith(".mjs")) continue;
    const content = after.get(p)?.content ?? "";
    totalBytes += content.length;
    if (/\bconsole\.log\s*\(|\bdebugger\b/.test(content)) debugFound = true;
    if (/\beval\s*\(|new Function\s*\(|child_process|process\.env/.test(content)) forbiddenFound = true;
  }
  checks.push({ name: "no_debug_leftovers", passed: !debugFound, detail: debugFound ? "console.log/debugger found in changed sources" : "No debug statements in changed sources" });
  checks.push({ name: "no_forbidden_patterns", passed: !forbiddenFound, detail: forbiddenFound ? "eval/Function/child_process/process.env found in changed sources" : "No eval/Function/child_process/process.env in changed sources" });
  checks.push({
    name: "change_size_sane",
    passed: changed.length <= 50 && totalBytes <= 200_000,
    detail: `${changed.length} changed file(s), ${totalBytes} bytes of changed source`,
  });
  void before;
  return checks;
}

async function credentialFor(agentId: string): Promise<string | null> {
  const cred = await prisma.agentCredential.findFirst({ where: { agentId }, orderBy: { createdAt: "desc" } });
  if (!cred) return null;
  try {
    return decryptSecret(cred.encryptedValue);
  } catch {
    return null;
  }
}

/**
 * Recover jobs whose lease expired (process crashed / was restarted mid-run).
 * Idempotent: only RUNNING jobs with lockedAt older than JOB_LEASE_MS are
 * touched, participants still in-flight are marked INFRA_ERROR (no fabricated
 * scores), and competitions whose participants are all terminal are finalized
 * through the normal state machine. Safe to run concurrently from multiple
 * instances: updates are status-guarded.
 */
export async function recoverAbandonedJobs(now: Date = new Date(), leaseMs: number = jobLeaseMs()): Promise<{ recovered: number }> {
  const staleBefore = new Date(now.getTime() - leaseMs);
  const stale = await prisma.executionJob.findMany({
    where: { status: "RUNNING", lockedAt: { lt: staleBefore } },
    select: { id: true, competitionId: true, participantId: true },
  });
  const affectedCompetitions = new Set<string>();
  for (const job of stale) {
    const claimed = await prisma.executionJob.updateMany({
      where: { id: job.id, status: "RUNNING" },
      data: { status: "FAILED", error: "Job lease expired; recovered as abandoned after process restart/interruption." },
    });
    if (claimed.count === 0) continue;
    if (job.participantId) {
      await prisma.competitionParticipant.updateMany({
        where: { id: job.participantId, status: { in: ["PENDING", "RUNNING", "EVALUATING"] } },
        data: { status: "INFRA_ERROR", failureKind: "INFRA_ERROR", failureReason: "Recovered: execution lease expired (worker interrupted). No score was fabricated.", finishedAt: now },
      });
    }
    affectedCompetitions.add(job.competitionId);
    await emitEvent(job.competitionId, job.participantId, "agent.failed", "INFRA_ERROR", "Recovered abandoned job after lease expiry (worker interrupted).", { recovered: true }).catch(() => undefined);
  }
  for (const competitionId of affectedCompetitions) {
    await finalizeCompetitionIfTerminal(competitionId).catch(() => undefined);
  }
  return { recovered: stale.length };
}

async function finalizeCompetitionIfTerminal(competitionId: string): Promise<void> {
  const comp = await prisma.competition.findUnique({
    where: { id: competitionId },
    include: { participants: { include: { evaluation: { select: { id: true } } } } },
  });
  if (!comp || ["COMPLETED", "FAILED", "CANCELLED"].includes(comp.status)) return;
  const terminal = ["SCORED", "FAILED", "TIMEOUT", "INFRA_ERROR", "CANCELLED"];
  if (!comp.participants.every((pp) => terminal.includes(pp.status))) return;
  const anyScored = comp.participants.some((pp) => pp.evaluation);
  const path: Record<string, string[]> = {
    PREPARING: ["RUNNING", "EVALUATING"],
    RUNNING: ["EVALUATING"],
    EVALUATING: [],
    QUEUED: ["PREPARING", "RUNNING", "EVALUATING"],
  };
  for (const step of path[comp.status] ?? []) {
    await prisma.competition.update({ where: { id: competitionId }, data: { status: step } });
  }
  if (anyScored) {
    await setCompetitionStatus(competitionId, "COMPLETED");
    await emitEvent(competitionId, null, "competition.completed", "COMPLETED", "Competition completed (recovered after interruption).", { recovered: true });
  } else {
    await prisma.competition.update({
      where: { id: competitionId },
      data: { status: "FAILED", completedAt: new Date(), error: "All participants failed or were lost to interruption; no scores were fabricated." },
    });
    await emitEvent(competitionId, null, "competition.completed", "FAILED", "Competition failed after recovery: no scored participants (no scores fabricated).", { recovered: true });
  }
}

async function touchJob(id: string): Promise<void> {
  await prisma.executionJob.update({ where: { id }, data: { lockedAt: new Date() } }).catch(() => undefined);
}

export async function processCompetition(competitionId: string): Promise<void> {
  const competition = await prisma.competition.findUniqueOrThrow({
    where: { id: competitionId },
    include: {
      benchmarkVersion: { include: { benchmark: true } },
      participants: { include: { agent: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (competition.status !== "QUEUED") return;

  const runner: RunnerMode = await resolveRunnerMode();
  // Beta backstop (the start route also refuses early): never execute on the
  // host-privilege local runner in beta mode unless explicitly opted in.
  if (runner === "local" && !betaAllowsLocalRunner()) {
    logWarn("beta.local_runner_blocked", { competitionId });
    throw new Error("Local runner disabled in beta mode (BETA_MODE=true): untrusted workloads require RUNNER_MODE=docker. Set BETA_ALLOW_LOCAL_RUNNER=true only for trusted-only workloads.");
  }
  // Atomic claim QUEUED → PREPARING prevents duplicate execution if the
  // queue processor is invoked twice concurrently.
  const claim = await prisma.competition.updateMany({
    where: { id: competitionId, status: "QUEUED" },
    data: { status: "PREPARING", runnerMode: runner, startedAt: competition.startedAt ?? new Date() },
  });
  if (claim.count === 0) return;
  await emitEvent(competitionId, null, "competition.created", "PREPARING", `Competition started on the ${runner} runner.`, { runner });

  const version = competition.benchmarkVersion;
  const templateDir = resolveTemplateDir(version.repoPath);
  const limits = safeParse<{ cpu?: number; memoryMb?: number }>(version.resourceLimitsJson, {});
  let anyScored = false;
  let anyInfraFailure = false;

  await setCompetitionStatus(competitionId, "RUNNING");

  for (const participant of competition.participants) {
    // Honour cancellation between participants: never start new work for a
    // cancelled competition, and mark not-yet-started participants CANCELLED.
    const current = await prisma.competition.findUnique({ where: { id: competitionId }, select: { status: true } });
    if (!current || current.status === "CANCELLED" || current.status === "FAILED") {
      await prisma.competitionParticipant.updateMany({
        where: { competitionId, status: "PENDING" },
        data: { status: "CANCELLED", finishedAt: new Date() },
      }).catch(() => undefined);
      break;
    }
    const pid = participant.id;
    const agentJob = await prisma.executionJob.create({
      data: { competitionId, participantId: pid, type: "AGENT_RUN", status: "RUNNING", attempts: 1, lockedAt: new Date() },
    });
    const startedAt = new Date();
    await prisma.competitionParticipant.update({ where: { id: pid }, data: { status: "RUNNING", startedAt } });
    await emitEvent(competitionId, pid, "agent.started", "RUNNING", `${participant.agent.name} started.`, { agentId: participant.agentId });

    let workspace: string | null = null;
    try {
      workspace = await createWorkspace(templateDir, `${competitionId.slice(-6)}-${pid.slice(-6)}`);
      await transpileTypeScript(workspace);
      const before = await snapshotWorkspace(workspace);
      const files = await collectAgentFiles(workspace);

      let credential: string | null = null;
      if (["OPENAI_COMPATIBLE", "ANTHROPIC", "GEMINI", "CUSTOM_HTTP"].includes(participant.agent.kind)) {
        credential = await credentialFor(participant.agentId);
      }

      const adapter = adapterForKind(participant.agent.kind);
      const runResult = await adapter.run({
        workspace,
        task: version.taskInstructions,
        expectedBehavior: version.expectedBehavior,
        files,
        timeLimitSec: version.timeLimitSec,
        runner,
        agent: {
          id: participant.agent.id,
          kind: participant.agent.kind,
          name: participant.agent.name,
          model: participant.agent.model,
          baseUrl: participant.agent.baseUrl,
          command: participant.agent.command,
          patchText: participant.agent.patchText,
          configJson: participant.agent.configJson,
        },
        credential,
        benchmarkSlug: version.benchmark.slug,
        onProgress: async (message) => {
          await emitEvent(competitionId, pid, "agent.progress", "RUNNING", message, {});
        },
      });

      const after = await snapshotWorkspace(workspace);
      const changed = changedFiles(before, after).filter((p) => p !== ".agentzero.patch" && !p.startsWith(".git/"));
      const patchSummary = changed.length ? changed.map((p) => `${before.has(p) ? "modified" : "added"} ${p}`).join("; ") : "No files changed";
      const patchText = buildPatchArtifact(before, after, changed);

      await prisma.competitionParticipant.update({
        where: { id: pid },
        data: {
          durationMs: runResult.durationMs,
          tokenUsage: runResult.tokenUsage,
          costUsd: runResult.costUsd,
          patchSummary: `${runResult.summary} | ${patchSummary}`,
          patchText,
          changedFilesJson: JSON.stringify(changed),
        },
      });
      await prisma.executionArtifact.create({
        data: { participantId: pid, kind: "PATCH", name: "patch.json", content: JSON.stringify({ summary: patchSummary, files: changed, contents: Object.fromEntries(changed.map((p) => [p, after.get(p)?.content ?? null])) }) },
      });

      if (runResult.outcome === "ERROR") {
        await prisma.competitionParticipant.update({
          where: { id: pid },
          data: { status: "FAILED", failureKind: "AGENT_ERROR", failureReason: runResult.summary, finishedAt: new Date() },
        });
        await prisma.executionJob.update({ where: { id: agentJob.id }, data: { status: "FAILED", error: runResult.summary.slice(0, 1000) } }).catch(() => undefined);
        await emitEvent(competitionId, pid, "agent.failed", "RUNNING", runResult.summary, { outcome: "ERROR" });
        continue;
      }

      await touchJob(agentJob.id);
      await emitEvent(competitionId, pid, "agent.patch_generated", "RUNNING", `Patch generated: ${patchSummary}`, { changedFiles: changed });
      await prisma.competitionParticipant.update({ where: { id: pid }, data: { status: "EVALUATING" } });
      await emitEvent(competitionId, pid, "tests.started", "EVALUATING", "Running visible, hidden and regression tests in the sandbox.", {});

      // Hidden tests enter the workspace only now, after the agent is done.
      const hiddenFiles = safeParse<string[]>(version.hiddenTestFilesJson, []);
      for (const rel of hiddenFiles) {
        const src = path.join(templateDir, "tests/hidden", path.basename(rel));
        const dest = path.join(workspace, "tests/hidden", path.basename(rel));
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest);
      }
      await transpileTypeScript(workspace);

      const visibleFiles = safeParse<string[]>(version.visibleTestFilesJson, []);
      const regressionFiles = safeParse<string[]>(version.regressionTestFilesJson, []);
      const results: RawTestResult[] = [];
      for (const f of visibleFiles) results.push(...(await runTestFile(workspace, path.join(workspace, "tests/visible", path.basename(f)), "visible", "VISIBLE", runner, limits)));
      for (const f of hiddenFiles) results.push(...(await runTestFile(workspace, path.join(workspace, "tests/hidden", path.basename(f)), "hidden", "HIDDEN", runner, limits)));
      for (const f of regressionFiles) results.push(...(await runTestFile(workspace, path.join(workspace, "tests/regression", path.basename(f)), "regression", "REGRESSION", runner, limits)));

      const testOps = results.map((r) =>
        prisma.testResult.create({
          data: { participantId: pid, testName: r.name, suite: r.suite, kind: r.kind, status: r.status, durationMs: r.durationMs, output: r.output?.slice(0, 4000) || null },
        })
      );
      if (testOps.length) await prisma.$transaction(testOps);
      await touchJob(agentJob.id);
      await emitEvent(competitionId, pid, "tests.completed", "EVALUATING", `Tests finished: ${results.filter((r) => r.status === "PASS").length}/${results.length} passing.`, {
        passed: results.filter((r) => r.status === "PASS").length,
        total: results.length,
      });

      const afterFinal = await snapshotWorkspace(workspace);
      const checks = qualityChecks(before, afterFinal, changed);
      const outcomes: TestOutcome[] = results.map((r) => ({ name: r.name, kind: r.kind, status: r.status }));
      const score = computeScore({
        tests: outcomes,
        qualityChecks: checks,
        durationMs: runResult.durationMs,
        timeLimitSec: version.timeLimitSec,
        timedOut: runResult.outcome === "TIMEOUT",
        infraError: false,
      });

      const finalStatus = runResult.outcome === "TIMEOUT" ? "TIMEOUT" : "SCORED";
      const persistOps: any[] = [];
      if (score) {
        persistOps.push(prisma.evaluationResult.create({
          data: {
            participantId: pid,
            totalScore: score.total,
            correctness: score.correctness,
            regression: score.regression,
            quality: score.quality,
            efficiency: score.efficiency,
            reliability: score.reliability,
            passed: score.passed,
            breakdownJson: JSON.stringify(score),
            scoringVersion: score.scoringVersion,
          },
        }));
        anyScored = true;
      }
      persistOps.push(
        prisma.competitionParticipant.update({
          where: { id: pid },
          data: {
            status: finalStatus,
            failureKind: runResult.outcome === "TIMEOUT" ? "TIMEOUT" : null,
            failureReason: runResult.outcome === "TIMEOUT" ? runResult.summary : null,
            finishedAt: new Date(),
          },
        })
      );
      // Atomic: a score without its participant status (or vice versa) can
      // never be observed by readers after a crash mid-write.
      await prisma.$transaction(persistOps);
      await prisma.executionJob.update({ where: { id: agentJob.id }, data: { status: "COMPLETED" } }).catch(() => undefined);
      await emitEvent(competitionId, pid, "evaluation.completed", "EVALUATING", score ? `Evaluation complete. Total score ${score.total}/100 (${score.passed ? "all functional tests pass" : "functional tests incomplete"}).` : "Evaluation produced no score.", { score: score?.total ?? null });
    } catch (err: any) {
      const message = String(err?.message || err).slice(0, 2000);
      const isInfra = /docker|template directory|ENOENT|ENOSPC|EACCES.*workspace/i.test(message)
        && !/git apply|corrupt patch|patch does not apply|require the Docker runner|Blocked outbound|credential|not configured|no .* configured|parseable|symlink/i.test(message);
      if (isInfra) anyInfraFailure = true;
      await prisma.competitionParticipant
        .update({
          where: { id: pid },
          data: {
            status: isInfra ? "INFRA_ERROR" : "FAILED",
            failureKind: isInfra ? "INFRA_ERROR" : "AGENT_ERROR",
            failureReason: message,
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined);
      await prisma.executionJob.update({ where: { id: agentJob.id }, data: { status: "FAILED", error: message.slice(0, 1000) } }).catch(() => undefined);
      await emitEvent(competitionId, pid, "agent.failed", isInfra ? "INFRA_ERROR" : "RUNNING", message, { infra: isInfra }).catch(() => undefined);
    } finally {
      if (workspace) await destroyWorkspace(workspace).catch(() => undefined);
      void startedAt;
    }
  }

  try {
    await setCompetitionStatus(competitionId, "EVALUATING");
  } catch {
    /* status may already be terminal via cancel */
  }
  const fresh = await prisma.competition.findUnique({ where: { id: competitionId } });
  if (fresh && fresh.status === "EVALUATING") {
    if (anyScored) {
      await setCompetitionStatus(competitionId, "COMPLETED");
      await emitEvent(competitionId, null, "competition.completed", "COMPLETED", "Competition completed. Results are available on the arena page.", {});
    } else {
      const why = anyInfraFailure
        ? "All scored participants were lost to infrastructure errors; no scores were fabricated."
        : "Every participant failed before evaluation (agent/configuration errors); no scores were fabricated.";
      await prisma.competition.update({ where: { id: competitionId }, data: { status: "FAILED", error: why, completedAt: new Date() } });
      await emitEvent(competitionId, null, "competition.completed", "FAILED", `Competition failed: ${why}`, {});
    }
  }
  await refreshLeaderboardSnapshots().catch(() => undefined);
}

function buildPatchArtifact(
  before: Map<string, { content: string }>,
  after: Map<string, { content: string }>,
  changed: string[]
): string {
  const parts: string[] = [];
  for (const p of changed) {
    parts.push(`--- ${p} (after) ---`);
    parts.push(after.get(p)?.content ?? "(deleted)");
    if (before.has(p)) {
      /* full before/after contents are stored in the PATCH artifact */
    }
  }
  return parts.join("\n").slice(0, 200_000);
}

function safeParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Leaderboard (computed from verified evaluations only)
// ---------------------------------------------------------------------------

export interface LeaderboardRow {
  agentId: string;
  agentName: string;
  provider: string;
  model: string | null;
  kind: string;
  isDemo: boolean;
  totalScore: number;
  adjustedScore: number;
  successRate: number;
  wilsonLow: number;
  wilsonHigh: number;
  benchmarkCount: number;
  evaluations: number;
  avgDurationMs: number | null;
  avgCostUsd: number | null;
  regressionRate: number;
  lastEvaluatedAt: string | null;
  language: string | null;
}

export async function computeLeaderboard(filters: {
  language?: string;
  category?: string;
  difficulty?: string;
  provider?: string;
  periodDays?: number;
}): Promise<LeaderboardRow[]> {
  const since = filters.periodDays ? new Date(Date.now() - filters.periodDays * 86400_000) : undefined;
  const evaluations = await prisma.evaluationResult.findMany({
    ...(since ? { where: { createdAt: { gte: since } } } : {}),
    include: {
      participant: {
        include: {
          agent: true,
          competition: { include: { benchmarkVersion: { include: { benchmark: true } } } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const filtered = evaluations.filter((e) => {
    const b = e.participant.competition.benchmarkVersion.benchmark;
    if (filters.language && b.language.toLowerCase() !== filters.language.toLowerCase()) return false;
    if (filters.category && b.category !== filters.category) return false;
    if (filters.difficulty && b.difficulty !== filters.difficulty) return false;
    if (filters.provider && e.participant.agent.provider.toLowerCase() !== filters.provider.toLowerCase()) return false;
    return true;
  });

  const globalMean = filtered.length ? filtered.reduce((a, e) => a + e.totalScore, 0) / filtered.length : 0;
  const byAgent = new Map<string, typeof filtered>();
  for (const e of filtered) {
    const arr = byAgent.get(e.participant.agentId) ?? [];
    arr.push(e);
    byAgent.set(e.participant.agentId, arr);
  }

  const rows: LeaderboardRow[] = [];
  for (const [agentId, evals] of byAgent) {
    const agent = evals[0].participant.agent;
    const scores = evals.map((e) => e.totalScore);
    const successes = evals.filter((e) => e.passed).length;
    const { wilsonInterval, adjustedMean } = await import("./scoring");
    const w = wilsonInterval(successes, evals.length);
    const durations = evals.map((e) => e.participant.durationMs).filter((v): v is number => typeof v === "number");
    const costs = evals.map((e) => e.participant.costUsd).filter((v): v is number => typeof v === "number");
    rows.push({
      agentId,
      agentName: agent.name,
      provider: agent.provider,
      model: agent.model,
      kind: agent.kind,
      isDemo: agent.isDemo,
      totalScore: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100,
      adjustedScore: adjustedMean(scores, globalMean),
      successRate: w.rate,
      wilsonLow: w.low,
      wilsonHigh: w.high,
      benchmarkCount: new Set(evals.map((e) => e.participant.competition.benchmarkVersion.benchmarkId)).size,
      evaluations: evals.length,
      avgDurationMs: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
      avgCostUsd: costs.length ? Math.round((costs.reduce((a, b) => a + b, 0) / costs.length) * 10000) / 10000 : null,
      regressionRate: Math.round((evals.filter((e) => e.regression >= 20).length / evals.length) * 100) / 100,
      lastEvaluatedAt: evals[0]?.createdAt.toISOString() ?? null,
      language: evals[0]?.participant.competition.benchmarkVersion.benchmark.language ?? null,
    });
  }
  return rows.sort((a, b) => b.adjustedScore - a.adjustedScore);
}

export async function refreshLeaderboardSnapshots(): Promise<void> {
  const rows = await computeLeaderboard({});
  for (const [i, row] of rows.entries()) {
    await prisma.leaderboardSnapshot.create({
      data: { agentId: row.agentId, rank: i + 1, period: "ALL", metricsJson: JSON.stringify(row) },
    });
  }
}
