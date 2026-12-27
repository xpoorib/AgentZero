import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, assertCanAccessOwned, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json } from "@/lib/http";
import { processQueue } from "@/lib/engine";
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const comp = await prisma.competition.findUnique({ where: { id } });
    if (!comp) throw new ApiError(404, "Competition not found");
    assertCanAccessOwned(user, comp.createdById);
    // Atomic claim DRAFT → QUEUED: concurrent duplicate starts cannot both win.
    const claim = await prisma.competition.updateMany({ where: { id, status: "DRAFT" }, data: { status: "QUEUED" } });
    if (claim.count === 0) throw new ApiError(409, `Competition is not DRAFT (currently ${comp.status}) — it may already be queued or running`, "INVALID_STATE");
    await audit(user.id, "competition.start", "Competition", id, {}, clientIp(_req));
    // Kick the in-process worker without blocking the response.
    setTimeout(() => { void processQueue(); }, 10);
    return json({ ok: true, status: "QUEUED" });
  } catch (e) { return errorResponse(e); }
}
