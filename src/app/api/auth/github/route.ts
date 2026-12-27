import { NextResponse } from "next/server";
export async function GET(req: Request) {
  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  if (!process.env.GITHUB_CLIENT_ID) {
    return NextResponse.redirect(`${base}/login?error=github-not-configured`);
  }
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID,
    redirect_uri: `${base}/api/auth/github/callback`,
    scope: "repo read:user",
    allow_signup: "true",
  });
  return NextResponse.redirect(`https://github.com/login/oauth/authorize?${params}`);
}
