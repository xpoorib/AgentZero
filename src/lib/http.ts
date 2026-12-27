import { NextResponse } from "next/server";
import { ApiError } from "./auth";
import { prisma } from "./db";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function errorResponse(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });
  }
  console.error("[agentzero] API error:", err);
  return NextResponse.json({ error: { code: "INTERNAL", message: "Internal server error" } }, { status: 500 });
}

export async function audit(userId: string | null, action: string, entityType?: string, entityId?: string, metadata: Record<string, unknown> = {}, ip?: string | null) {
  try {
    await prisma.auditLog.create({
      data: { userId, action, entityType, entityId, metadataJson: JSON.stringify(metadata), ip: ip ?? undefined },
    });
  } catch {
    /* audit must never break the request path */
  }
}

export function clientIp(req: Request): string | null {
  // X-Forwarded-For is attacker-controlled unless a trusted reverse proxy
  // strips/sets it. Only honour forwarding headers when the operator has
  // explicitly deployed behind a trusted proxy (TRUST_PROXY=true); otherwise
  // rate-limit keys fall back to a UA-based bucket (see auth routes).
  if (process.env.TRUST_PROXY === "true") {
    return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
  }
  return null;
}

/** Stable rate-limit identity: trusted IP when available, else UA hash. */
export function rateLimitIdentity(req: Request): string {
  const ip = clientIp(req);
  if (ip) return ip;
  const ua = req.headers.get("user-agent") || "unknown";
  let h = 0;
  for (let i = 0; i < ua.length; i++) h = (h * 31 + ua.charCodeAt(i)) | 0;
  return `ua:${(h >>> 0).toString(36)}`;
}

// Simple in-memory rate limiter (single-instance). For multi-instance prod,
// swap for Redis/Upstash — the interface is intentionally tiny.
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

export function assertRateLimit(key: string, limit: number, windowMs: number) {
  if (!rateLimit(key, limit, windowMs)) throw new ApiError(429, "Too many requests — slow down and retry shortly.", "RATE_LIMITED");
}

export function parsePagination(req: Request, max = 100) {
  const url = new URL(req.url);
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.min(max, Math.max(1, parseInt(url.searchParams.get("pageSize") || "20", 10) || 20));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function paginationMeta(total: number, page: number, pageSize: number) {
  return { total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}
