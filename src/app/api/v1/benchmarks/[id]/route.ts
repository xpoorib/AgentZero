import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    const b = await prisma.benchmark.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: {
        versions: { orderBy: { createdAt: "desc" }, include: { competitions: { orderBy: { createdAt: "desc" }, take: 10, include: { participants: { include: { agent: true, evaluation: true } } } } } },
      },
    });
    if (!b || (b.visibility === "PRIVATE" && b.ownerId !== user?.id && user?.role !== "ADMIN")) {
      return json({ error: { code: "NOT_FOUND", message: "Benchmark not found" } }, 404);
    }
    // Hidden test contents are never exposed — only file counts/names of
    // visible tests are part of the public contract.
    const safe = {
      ...b,
      versions: b.versions.map((v) => ({
        ...v,
        hiddenTestFilesJson: undefined,
        hiddenTestCount: (JSON.parse(v.hiddenTestFilesJson || "[]") as string[]).length,
      })),
    };
    return json({ benchmark: safe });
  } catch (e) { return errorResponse(e); }
}
