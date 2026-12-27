import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { signSession, verifyPassword } from "@/lib/crypto";
import { SESSION_COOKIE, ApiError } from "@/lib/auth";
import { audit, assertRateLimit, clientIp, errorResponse, json } from "@/lib/http";
import { parseBody, loginSchema } from "@/lib/validation";

export async function POST(req: Request) {
  try {
    assertRateLimit(`login:${clientIp(req)}`, 20, 60_000);
    const body = parseBody(loginSchema, await req.json().catch(() => ({})));
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user || user.deletedAt || !verifyPassword(body.password, user.passwordHash)) {
      throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }
    const jar = await cookies();
    jar.set(SESSION_COOKIE, signSession({ sub: user.id, email: user.email, role: user.role }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 24 * 3600 });
    await audit(user.id, "auth.login", "User", user.id, {}, clientIp(req));
    return json({ id: user.id, email: user.email, name: user.name, role: user.role });
  } catch (e) { return errorResponse(e); }
}
