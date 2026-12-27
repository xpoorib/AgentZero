import { prisma } from "@/lib/db";
import { json } from "@/lib/http";
import { resolveRunnerMode } from "@/lib/runner";
export async function GET() {
  let db = "down";
  try { await prisma.$queryRaw`SELECT 1`; db = "up"; } catch {}
  return json({ status: db === "up" ? "ok" : "degraded", database: db, runnerCapabilities: { mode: await resolveRunnerMode(), requested: process.env.RUNNER_MODE || "auto" }, time: new Date().toISOString() }, db === "up" ? 200 : 503);
}
