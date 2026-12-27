import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Operational queue status against a throwaway database bootstrapped with
 * the shipped offline DDL: per-process concurrency defaults, job counts by
 * status, and expired-lease detection (the readiness/admin surface).
 */
describe("queue status reporting", () => {
  let tmpDir: string;
  let prisma: any;
  let getQueueStatus: any;

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "az-queue-"));
    const dbUrl = `file:${path.join(tmpDir, "test.db")}`;
    execFileSync("node", ["scripts/bootstrap-db.mjs"], {
      cwd: path.resolve(__dirname, "../.."),
      env: { ...process.env, DATABASE_URL: dbUrl },
      stdio: "pipe",
    });
    process.env.DATABASE_URL = dbUrl;
    delete process.env.AGENTZERO_MAX_CONCURRENT_COMPETITIONS;
    delete process.env.AGENTZERO_JOB_LEASE_MS;
    const db = await import("@/lib/db");
    prisma = db.prisma;
    const engine = await import("@/lib/engine");
    getQueueStatus = engine.getQueueStatus;

    const user = await prisma.user.create({ data: { email: "queue@test.dev", name: "Queue" } });
    const benchmark = await prisma.benchmark.create({
      data: { slug: "queue-bench", name: "B", description: "d", category: "BUG_FIX", ownerId: user.id },
    });
    const version = await prisma.benchmarkVersion.create({
      data: { benchmarkId: benchmark.id, repoPath: "calculator", taskInstructions: "t" },
    });
    const agent = await prisma.agent.create({ data: { name: "A", kind: "NOOP_DEMO", ownerId: user.id } });
    const competition = await prisma.competition.create({
      data: { name: "queued-run", createdById: user.id, benchmarkVersionId: version.id, status: "RUNNING" },
    });
    const participant = await prisma.competitionParticipant.create({
      data: { competitionId: competition.id, agentId: agent.id, status: "RUNNING" },
    });
    const now = Date.now();
    await prisma.executionJob.createMany({
      data: [
        { competitionId: competition.id, participantId: participant.id, type: "AGENT_RUN", status: "QUEUED", attempts: 0 },
        { competitionId: competition.id, participantId: participant.id, type: "AGENT_RUN", status: "RUNNING", attempts: 1, lockedAt: new Date(now) },
        { competitionId: competition.id, participantId: participant.id, type: "EVALUATE", status: "RUNNING", attempts: 1, lockedAt: new Date(now - 2 * 60 * 60_000) },
        { competitionId: competition.id, participantId: participant.id, type: "EVALUATE", status: "FAILED", attempts: 1, lockedAt: new Date(now - 3_600_000), error: "probe" },
        { competitionId: competition.id, participantId: participant.id, type: "AGENT_RUN", status: "COMPLETED", attempts: 1, lockedAt: new Date(now - 3_600_000) },
      ],
    });
  }, 120_000);

  afterAll(async () => {
    await prisma?.$disconnect?.().catch(() => undefined);
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("reports counts by status and exactly the expired leases", async () => {
    const status = await getQueueStatus(new Date());
    expect(status.jobs).toMatchObject({ QUEUED: 1, RUNNING: 2, FAILED: 1, COMPLETED: 1 });
    expect(status.failedJobs).toBe(1);
    expect(status.expiredLeases).toBe(1);
    expect(status.competitions.RUNNING).toBe(1);
    expect(status.perProcess.maxConcurrentCompetitions).toBe(2);
    expect(status.perProcess.runningCompetitions).toBe(0);
    expect(status.perProcess.accepting).toBe(true);
    expect(status.leaseMs).toBe(20 * 60_000);
  });
});
