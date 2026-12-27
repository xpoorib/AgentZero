import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { hashPassword, signSession } from "@/lib/crypto";
import { SESSION_COOKIE, ApiError } from "@/lib/auth";
import { audit, assertRateLimit, clientIp, errorResponse, json, rateLimitIdentity } from "@/lib/http";
import { parseBody, registerSchema } from "@/lib/validation";
import { registrationOpen } from "@/lib/beta";

export async function POST(req: Request) {
  try {
    assertRateLimit(`register:${rateLimitIdentity(req)}`, 10, 60_000);
    if (!registrationOpen()) throw new ApiError(403, "Registration is disabled in beta mode", "REGISTRATION_CLOSED");
    const body = parseBody(registerSchema, await req.json().catch(() => ({})));
    assertRateLimit(`register-email:${body.email.toLowerCase()}`, 5, 60_000);
    const existing = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (existing) throw new ApiError(409, "An account with this email already exists", "CONFLICT");
    const user = await prisma.user.create({
      data: { email: body.email.toLowerCase(), name: body.name || null, passwordHash: hashPassword(body.password), profile: { create: {} } },
    });
    const jar = await cookies();
    jar.set(SESSION_COOKIE, signSession({ sub: user.id, email: user.email, role: user.role }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 24 * 3600 });
    await audit(user.id, "auth.register", "User", user.id, {}, clientIp(req));
    return json({ id: user.id, email: user.email, name: user.name, role: user.role }, 201);
  } catch (e) { return errorResponse(e); }
}
