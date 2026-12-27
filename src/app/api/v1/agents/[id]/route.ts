import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { getCurrentUser, requireUser, assertCanAccessOwned, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json } from "@/lib/http";
import { parseBody, agentSchema } from "@/lib/validation";
import { outboundUrlError } from "@/lib/urlguard";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser();
    const agent = await prisma.agent.findUnique({ where: { id }, include: { credentials: { select: { id: true, kind: true, lastFour: true, createdAt: true } } } });
    if (!agent) return json({ error: { code: "NOT_FOUND", message: "Agent not found" } }, 404);
    const mine = user && (agent.ownerId === user.id || user.role === "ADMIN");
    if (agent.ownerId && !mine) return json({ error: { code: "NOT_FOUND", message: "Agent not found" } }, 404);
    return json({ agent: { ...agent, patchText: mine ? agent.patchText : undefined } });
  } catch (e) { return errorResponse(e); }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const agent = await prisma.agent.findUniqueOrThrow({ where: { id } }).catch(() => { throw new ApiError(404, "Agent not found"); });
    assertCanAccessOwned(user, agent.ownerId);
    const body = parseBody(agentSchema.partial(), await req.json().catch(() => ({})));
    if (body.baseUrl) { const urlErr = await outboundUrlError(body.baseUrl); if (urlErr) throw new ApiError(422, urlErr, "UNSAFE_URL"); }
    const updated = await prisma.agent.update({
      where: { id },
      data: {
        ...(body.name ? { name: body.name } : {}),
        ...(body.provider ? { provider: body.provider } : {}),
        ...(body.model !== undefined ? { model: body.model || null } : {}),
        ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl || null } : {}),
        ...(body.command !== undefined ? { command: body.command || null } : {}),
        ...(body.patchText !== undefined ? { patchText: body.patchText || null } : {}),
        ...(body.systemPrompt !== undefined ? { systemPrompt: body.systemPrompt || null } : {}),
      },
    });
    if (body.apiKey) {
      await prisma.agentCredential.create({ data: { agentId: id, kind: "API_KEY", encryptedValue: encryptSecret(body.apiKey), lastFour: body.apiKey.slice(-4) } });
      await audit(user.id, "agent.credential_rotate", "Agent", id, {}, clientIp(req));
    }
    return json({ agent: updated });
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getCurrentUser(); requireUser(user);
    const agent = await prisma.agent.findUnique({ where: { id } });
    if (!agent) return json({ error: { code: "NOT_FOUND", message: "Agent not found" } }, 404);
    assertCanAccessOwned(user, agent.ownerId);
    await prisma.agent.update({ where: { id }, data: { isActive: false } });
    await audit(user.id, "agent.deactivate", "Agent", id, {}, null);
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
