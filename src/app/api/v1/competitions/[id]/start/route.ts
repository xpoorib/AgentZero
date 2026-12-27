import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, assertCanAccessOwned, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json } from "@/lib/http";
import { processQueue } from "@/lib/engine";
import { resolveRunnerMode } from "@/lib/runner";
import { betaAllowsLocalRunner, untrustedAgents } from "@/lib/beta";
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const comp = await prisma.competition.findUnique({ where: { id } });
    if (!comp) throw new ApiError(404, "Competition not found");
    assertCanAccessOwned(user, comp.createdById);
    // Beta policy: only trusted agent configurations may execute, and the
    // local runner (host-privilege execution) is disabled in beta mode
    // unless the operator explicitly opted in for trusted-only workloads.
    const participants = await prisma.competitionParticipant.findMany({
      where: { competitionId: id },
      include: { agent: { select: { id: true, name: true, kind: true } } },
    });
    const untrusted = untrustedAgents(participants.map((p) => p.agent));
    if (untrusted.length) {
      await audit(user.id, "beta.start_denied_untrusted_agent", "Competition", id, { agents: untrusted.map((a) => a.name) }, clientIp(_req));
      throw new ApiError(403, `Beta mode: agent(s) not trusted for execution: ${untrusted.map((a) => a.name).join(", ")}`, "AGENT_NOT_TRUSTED");
    }
    if (!betaAllowsLocalRunner() && (await resolveRunnerMode()) === "local") {
      await audit(user.id, "beta.start_denied_local_runner", "Competition", id, {}, clientIp(_req));
      throw new ApiError(403, "Beta mode: local runner disabled (use RUNNER_MODE=docker, or BETA_ALLOW_LOCAL_RUNNER=true for trusted-only workloads)", "LOCAL_RUNNER_DISABLED");
    }
    // Atomic claim DRAFT → QUEUED: concurrent duplicate starts cannot both win.
    const claim = await prisma.competition.updateMany({ where: { id, status: "DRAFT" }, data: { status: "QUEUED" } });
    if (claim.count === 0) throw new ApiError(409, `Competition is not DRAFT (currently ${comp.status}) — it may already be queued or running`, "INVALID_STATE");
    await audit(user.id, "competition.start", "Competition", id, {}, clientIp(_req));
    // Kick the in-process worker without blocking the response.
    setTimeout(() => { void processQueue(); }, 10);
    return json({ ok: true, status: "QUEUED" });
  } catch (e) { return errorResponse(e); }
}
