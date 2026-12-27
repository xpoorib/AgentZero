import { prisma } from "@/lib/db";
import { randomApiKey } from "@/lib/crypto";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { audit, clientIp, errorResponse, json } from "@/lib/http";
import { parseBody, apiKeySchema } from "@/lib/validation";
export async function GET() {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const keys = await prisma.apiKey.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, lastUsedAt: true, expiresAt: true, revokedAt: true, createdAt: true } });
    return json({ apiKeys: keys });
  } catch (e) { return errorResponse(e); }
}
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const body = parseBody(apiKeySchema, await req.json().catch(() => ({})));
    const { full, prefix, hash } = randomApiKey();
    const key = await prisma.apiKey.create({
      data: { userId: user.id, name: body.name, keyHash: hash, prefix, expiresAt: body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86400_000) : null },
    });
    await audit(user.id, "api_key.create", "ApiKey", key.id, { name: body.name }, clientIp(req));
    return json({ apiKey: { ...key, keyHash: undefined }, secret: full, warning: "Store this secret now — it is shown once and only its hash is kept." }, 201);
  } catch (e) { return errorResponse(e); }
}
