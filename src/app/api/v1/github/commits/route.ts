import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const url = new URL(req.url);
    const full = url.searchParams.get("repo"); const branch = url.searchParams.get("branch") || "main";
    const parts = (full || "").split("/");
    if (parts.length !== 2 || !parts.every((s) => /^[A-Za-z0-9_.-]+$/.test(s))) throw new ApiError(422, "repo=owner/name is required");
    const [owner, repo] = parts.map(encodeURIComponent);
    const u = await prisma.user.findUnique({ where: { id: user.id } });
    const token = u?.githubTokenEncrypted ? decryptSecret(u.githubTokenEncrypted) : null;
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=20`, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json" } });
    if (!res.ok) throw new ApiError(502, `GitHub API error ${res.status}`);
    const data = await res.json();
    return json({ commits: data.map((c: any) => ({ sha: c.sha, message: c.commit?.message?.split("\n")[0], date: c.commit?.committer?.date })) });
  } catch (e) { return errorResponse(e); }
}
