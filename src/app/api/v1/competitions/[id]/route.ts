import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await getCurrentUser();
    const competition = await prisma.competition.findUnique({
      where: { id },
      include: {
        benchmarkVersion: { include: { benchmark: true } },
        repository: true,
        participants: { orderBy: { createdAt: "asc" }, include: { agent: { select: { id: true, name: true, kind: true, provider: true, model: true, isDemo: true } }, evaluation: true, testResults: true, artifacts: { select: { id: true, kind: true, name: true, createdAt: true } } } },
        events: { orderBy: { createdAt: "asc" }, take: 500 },
      },
    });
    if (!competition) return json({ error: { code: "NOT_FOUND", message: "Competition not found" } }, 404);
    return json({ competition });
  } catch (e) { return errorResponse(e); }
}
