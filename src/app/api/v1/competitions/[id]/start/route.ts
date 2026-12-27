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
    if (comp.status !== "DRAFT") throw new ApiError(409, `Competition must be DRAFT to start (currently ${comp.status})`, "INVALID_STATE");
    await prisma.competition.update({ where: { id }, data: { status: "QUEUED" } });
    await audit(user.id, "competition.start", "Competition", id, {}, clientIp(_req));
    // Kick the in-process worker without blocking the response.
    setTimeout(() => { void processQueue(); }, 10);
    return json({ ok: true, status: "QUEUED" });
  } catch (e) { return errorResponse(e); }
}
