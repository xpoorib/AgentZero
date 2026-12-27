import { prisma } from "@/lib/db";
import { errorResponse, json } from "@/lib/http";
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    // id may be a participant id or an evaluation id.
    const participant = await prisma.competitionParticipant.findFirst({
      where: { OR: [{ id }, { evaluation: { id } }] },
      include: {
        agent: { select: { id: true, name: true, kind: true, provider: true, model: true, isDemo: true } },
        evaluation: true, testResults: true,
        competition: { include: { benchmarkVersion: { include: { benchmark: true } }, repository: true } },
        artifacts: { select: { id: true, kind: true, name: true } },
      },
    });
    if (!participant) return json({ error: { code: "NOT_FOUND", message: "Result not found" } }, 404);
    return json({ result: participant });
  } catch (e) { return errorResponse(e); }
}
