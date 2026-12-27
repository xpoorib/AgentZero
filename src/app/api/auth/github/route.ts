import crypto from "node:crypto";
import { NextResponse } from "next/server";

const GH_STATE_COOKIE = "az_gh_state";

export async function GET(req: Request) {
  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  if (!process.env.GITHUB_CLIENT_ID) {
    return NextResponse.redirect(`${base}/login?error=github-not-configured`);
  }
  // Anti-CSRF/login-CSRF state: random value bound to this browser via cookie.
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID,
    redirect_uri: `${base}/api/auth/github/callback`,
    scope: "repo read:user",
    state,
    allow_signup: "true",
  });
  const res = NextResponse.redirect(`https://github.com/login/oauth/authorize?${params}`);
  res.cookies.set(GH_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 600 });
  return res;
}
