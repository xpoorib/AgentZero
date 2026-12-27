import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, assertCanAccessOwned } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const repo = await prisma.repository.findUnique({ where: { id } });
    if (!repo) return json({ error: { code: "NOT_FOUND", message: "Repository not found" } }, 404);
    assertCanAccessOwned(user, repo.ownerId);
    await prisma.repositoryConnection.updateMany({ where: { repositoryId: id, userId: user.id }, data: { status: "REVOKED" } });
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
