import { NextRequest, NextResponse } from "next/server";

/**
 * Edge middleware: request-size guard + baseline security headers.
 *
 * - Bodies over MAX_BODY_BYTES on /api paths are rejected before route
 *   handlers parse them (defence-in-depth against parser memory exhaustion;
 *   the largest legitimate payloads are agent patches well under this cap).
 * - Security headers on every response.
 */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const config = { matcher: "/api/:path*" };

export default function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const len = req.headers.get("content-length");
    if (len) {
      const n = Number(len);
      if (Number.isFinite(n) && n > MAX_BODY_BYTES) {
        return NextResponse.json(
          { error: { code: "PAYLOAD_TOO_LARGE", message: `Request body exceeds ${MAX_BODY_BYTES} bytes` } },
          { status: 413 }
        );
      }
    }
  }
  const res = NextResponse.next();
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return res;
}
