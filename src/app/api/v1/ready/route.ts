import { prisma } from "@/lib/db";
import { json } from "@/lib/http";
import { getQueueStatus } from "@/lib/engine";
import { isBetaMode } from "@/lib/beta";

/**
 * Readiness probe: database reachability + queue acceptance.
 * Aggregate counts only — no ids, hostnames, paths, or secrets.
 * (Liveness remains GET /api/v1/health.)
 */
export async function GET() {
  let dbUp = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbUp = true;
  } catch {
    dbUp = false;
  }
  if (!dbUp) return json({ status: "not-ready", database: "down" }, 503);
  const queue = await getQueueStatus().catch(() => null);
  return json({
    status: "ready",
    database: "up",
    betaMode: isBetaMode(),
    queue: queue
      ? {
          accepting: queue.perProcess.accepting,
          runningCompetitions: queue.perProcess.runningCompetitions,
          queuedCompetitions: queue.competitions.QUEUED ?? 0,
          expiredLeases: queue.expiredLeases,
        }
      : null,
    time: new Date().toISOString(),
  });
}
