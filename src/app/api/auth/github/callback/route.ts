import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { encryptSecret, signSession } from "@/lib/crypto";
import { SESSION_COOKIE } from "@/lib/auth";
import { audit } from "@/lib/http";
import { registrationOpen } from "@/lib/beta";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const base = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  // Verify anti-CSRF state cookie set by /api/auth/github.
  const cookieState = (req.headers.get("cookie") || "").match(/(?:^|;\s*)az_gh_state=([^;]+)/)?.[1];
  const stateOk = cookieState && url.searchParams.get("state") === decodeURIComponent(cookieState);
  if (!stateOk) return NextResponse.redirect(`${base}/login?error=github-state`);
  if (!process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET) {
    return NextResponse.redirect(`${base}/dashboard/repositories?github=not-configured`);
  }
  if (!code) return NextResponse.redirect(`${base}/login?error=github`);
  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code }),
    });
    const tokenJson: any = await tokenRes.json();
    if (!tokenJson.access_token) throw new Error(tokenJson.error_description || "token exchange failed");
    const token = tokenJson.access_token as string;
    const meRes = await fetch("https://api.github.com/user", { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } });
    const me: any = await meRes.json();
    if (!me.id) throw new Error("could not load GitHub user");
    let user = await prisma.user.findFirst({ where: { OR: [{ githubId: String(me.id) }, { email: me.email || "__none__" }] } });
    if (!user && !registrationOpen()) return NextResponse.redirect(`${base}/login?error=registration-closed`);
    if (!user) {
      user = await prisma.user.create({ data: { email: me.email || `gh-${me.id}@agentzero.local`, name: me.name || me.login, githubId: String(me.id), githubLogin: me.login, githubTokenEncrypted: encryptSecret(token), emailVerifiedAt: me.email ? new Date() : null, profile: { create: { avatarUrl: me.avatar_url } } } });
    } else {
      user = await prisma.user.update({ where: { id: user.id }, data: { githubId: String(me.id), githubLogin: me.login, githubTokenEncrypted: encryptSecret(token) } });
    }
    await audit(user.id, "auth.github", "User", user.id, { login: me.login });
    const res = NextResponse.redirect(`${base}/dashboard/repositories?github=connected`);
    res.cookies.delete("az_gh_state");
    res.cookies.set(SESSION_COOKIE, signSession({ sub: user.id, email: user.email, role: user.role }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 7 * 24 * 3600 });
    return res;
  } catch (e) {
    console.error("[agentzero] GitHub callback failed", e);
    return NextResponse.redirect(`${base}/login?error=github-failed`);
  }
}
