import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, assertCanAccessOwned, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
import { emitEvent } from "@/lib/engine";
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const comp = await prisma.competition.findUnique({ where: { id } });
    if (!comp) throw new ApiError(404, "Competition not found");
    assertCanAccessOwned(user, comp.createdById);
    if (["COMPLETED", "FAILED", "CANCELLED"].includes(comp.status)) throw new ApiError(409, `Competition is already ${comp.status}`);
    await prisma.competition.update({ where: { id }, data: { status: "CANCELLED", completedAt: new Date() } });
    await prisma.competitionParticipant.updateMany({ where: { competitionId: id, status: { in: ["PENDING", "RUNNING", "EVALUATING"] } }, data: { status: "CANCELLED", finishedAt: new Date() } });
    await emitEvent(id, null, "competition.completed", "CANCELLED", "Competition cancelled by its owner.");
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
