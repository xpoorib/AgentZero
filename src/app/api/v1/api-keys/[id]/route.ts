import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const key = await prisma.apiKey.findUnique({ where: { id } });
    if (!key || key.userId !== user.id) throw new ApiError(404, "API key not found");
    await prisma.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
