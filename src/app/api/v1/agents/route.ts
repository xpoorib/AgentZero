import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { getCurrentUser, requireUser, assertCanAccessOwned, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json, paginationMeta, parsePagination } from "@/lib/http";
import { parseBody, agentSchema } from "@/lib/validation";
import { outboundUrlError } from "@/lib/urlguard";

const DEMO_KINDS = ["REFERENCE_DEMO", "NOOP_DEMO"];

function publicAgent(a: any) {
  const { patchText, ...rest } = a;
  // patchText is owner configuration shown only to the owner in the dashboard;
  // public listings strip it below by caller.
  return { ...rest, ...(a.__includePatch ? { patchText } : {}) };
}

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    const { page, pageSize, skip } = parsePagination(req);
    const url = new URL(req.url);
    const where: any = { isActive: true };
    if (url.searchParams.get("kind")) where.kind = url.searchParams.get("kind");
    if (url.searchParams.get("mine") === "true") { if (!user) return json({ agents: [], pagination: paginationMeta(0, page, pageSize) }); where.ownerId = user.id; }
    else where.OR = [{ ownerId: null }, ...(user ? [{ ownerId: user.id }] : [])];
    // System/demo agents have ownerId null; user agents only visible to owner/admin.
    const [total, rows] = await prisma.$transaction([
      prisma.agent.count({ where }),
      prisma.agent.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: pageSize, include: { credentials: { select: { id: true, kind: true, lastFour: true } } } }),
    ]);
    const agents = rows.map((a) => {
      const mine = user && (a.ownerId === user.id || user.role === "ADMIN");
      return { ...a, patchText: mine ? a.patchText : undefined, credentials: a.credentials };
    });
    return json({ agents, pagination: paginationMeta(total, page, pageSize) });
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const body = parseBody(agentSchema, await req.json().catch(() => ({})));
    const urlErr = await outboundUrlError(body.baseUrl || (body as any).endpointUrl || null);
    if (urlErr) throw new ApiError(422, urlErr, "UNSAFE_URL");
    const isDemo = DEMO_KINDS.includes(body.kind);
    const agent = await prisma.agent.create({
      data: {
        ownerId: user.id, name: body.name, kind: body.kind,
        provider: body.provider || body.kind, model: body.model || null,
        baseUrl: body.baseUrl || (body as any).endpointUrl || null,
        command: body.command || null, patchText: body.patchText || null,
        systemPrompt: body.systemPrompt || null,
        languagesJson: JSON.stringify(body.languages || []),
        isDemo,
      },
    });
    if (body.apiKey) {
      await prisma.agentCredential.create({
        data: { agentId: agent.id, kind: "API_KEY", encryptedValue: encryptSecret(body.apiKey), lastFour: body.apiKey.slice(-4) },
      });
    }
    await audit(user.id, "agent.create", "Agent", agent.id, { kind: body.kind }, clientIp(req));
    return json({ agent: { ...agent, hasCredential: !!body.apiKey } }, 201);
  } catch (e) { return errorResponse(e); }
}
