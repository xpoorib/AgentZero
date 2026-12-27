import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Gate 3/5 integration: abandoned-job recovery against a throwaway database
 * bootstrapped with the exact offline DDL shipped in scripts/bootstrap-db.mjs.
 * Verifies lease expiry → participant INFRA_ERROR (no fabricated score),
 * competition finalization, and that fresh leases are untouched.
 */
describe("abandoned job recovery", () => {
  let tmpDir: string;
  let prisma: any;
  let recoverAbandonedJobs: any;
  let ids: { competitionId: string; participantId: string; staleJobId: string; freshJobId: string };

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "az-recovery-"));
    const dbUrl = `file:${path.join(tmpDir, "test.db")}`;
    execFileSync("node", ["scripts/bootstrap-db.mjs"], {
      cwd: path.resolve(__dirname, "../.."),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    process.env.DATABASE_URL = dbUrl;
    const db = await import("@/lib/db");
    prisma = db.prisma;
    const engine = await import("@/lib/engine");
    recoverAbandonedJobs = engine.recoverAbandonedJobs;

    const user = await prisma.user.create({ data: { email: "recovery@test.dev", name: "Recovery" } });
    const benchmark = await prisma.benchmark.create({
      data: { slug: "recovery-bench", name: "B", description: "d", category: "BUG_FIX", ownerId: user.id },
    });
    const version = await prisma.benchmarkVersion.create({
      data: { benchmarkId: benchmark.id, repoPath: "calculator", taskInstructions: "t" },
    });
    const agent = await prisma.agent.create({ data: { name: "A", kind: "NOOP_DEMO", ownerId: user.id } });
    const competition = await prisma.competition.create({
      data: {
        name: "abandoned-run",
        createdById: user.id,
        benchmarkVersionId: version.id,
        status: "RUNNING",
        startedAt: new Date(Date.now() - 3_600_000),
      },
    });
    const participant = await prisma.competitionParticipant.create({
      data: { competitionId: competition.id, agentId: agent.id, status: "RUNNING", startedAt: new Date(Date.now() - 3_600_000) },
    });
    const stale = await prisma.executionJob.create({
      data: {
        competitionId: competition.id,
        participantId: participant.id,
        type: "AGENT_RUN",
        status: "RUNNING",
        attempts: 1,
        lockedAt: new Date(Date.now() - 3_600_000),
      },
    });
    const fresh = await prisma.executionJob.create({
      data: {
        competitionId: competition.id,
        participantId: participant.id,
        type: "EVALUATE",
        status: "RUNNING",
        attempts: 1,
        lockedAt: new Date(),
      },
    });
    ids = { competitionId: competition.id, participantId: participant.id, staleJobId: stale.id, freshJobId: fresh.id };
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect?.().catch(() => undefined);
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("recovers expired leases, fabricates no score, and finalizes the competition as FAILED", async () => {
    const result = await recoverAbandonedJobs(new Date(), 20 * 60_000);
    expect(result.recovered).toBeGreaterThanOrEqual(1);

    const participant = await prisma.competitionParticipant.findUnique({ where: { id: ids.participantId } });
    expect(participant.status).toBe("INFRA_ERROR");
    expect(participant.failureKind).toBe("INFRA_ERROR");

    const evaluation = await prisma.evaluationResult.findUnique({ where: { participantId: ids.participantId } });
    expect(evaluation).toBeNull();

    const staleJob = await prisma.executionJob.findUnique({ where: { id: ids.staleJobId } });
    expect(staleJob.status).toBe("FAILED");
    expect(staleJob.error).toMatch(/lease expired/i);

    const freshJob = await prisma.executionJob.findUnique({ where: { id: ids.freshJobId } });
    expect(freshJob.status).toBe("RUNNING");

    const competition = await prisma.competition.findUnique({ where: { id: ids.competitionId } });
    expect(competition.status).toBe("FAILED");
    expect(competition.error).toMatch(/no scores were fabricated/i);
  });

  it("is idempotent: a second sweep changes nothing", async () => {
    const before = await prisma.competition.findUnique({ where: { id: ids.competitionId } });
    await recoverAbandonedJobs(new Date(), 20 * 60_000);
    const after = await prisma.competition.findUnique({ where: { id: ids.competitionId } });
    expect(after.status).toBe(before.status);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });
});
