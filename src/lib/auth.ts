import { cookies } from "next/headers";
import { prisma } from "./db";
import { sha256, verifySession } from "./crypto";

export const SESSION_COOKIE = "az_session";

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
  githubLogin: string | null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  let userId: string | null = null;
  let email = "";

  if (token) {
    const payload = verifySession(token);
    if (payload) {
      userId = payload.sub;
      email = payload.email;
    }
  }

  if (!userId) {
    // API-key auth: Authorization: Bearer az_live_...
    const key = (await import("next/headers")).headers;
    const auth = (await key()).get("authorization") || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (bearer.startsWith("az_live_")) {
      const row = await prisma.apiKey.findUnique({ where: { keyHash: sha256(bearer) } });
      if (row && !row.revokedAt && (!row.expiresAt || row.expiresAt > new Date())) {
        userId = row.userId;
        prisma.apiKey
          .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
          .catch(() => undefined);
      }
    }
  }

  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) return null;
  void email;
  return { id: user.id, email: user.email, name: user.name, role: user.role, githubLogin: user.githubLogin };
}

export function requireUser(user: AuthUser | null): asserts user is AuthUser {
  if (!user) throw new ApiError(401, "Authentication required");
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = "ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function assertCanAccessOwned(user: AuthUser, ownerId: string | null | undefined) {
  if (user.role === "ADMIN") return;
  if (!ownerId || ownerId !== user.id) throw new ApiError(403, "You do not have access to this resource", "FORBIDDEN");
}
