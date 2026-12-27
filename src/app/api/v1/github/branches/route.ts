import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const full = new URL(req.url).searchParams.get("repo");
    const parts = (full || "").split("/");
    if (parts.length !== 2 || !parts.every((s) => /^[A-Za-z0-9_.-]+$/.test(s))) throw new ApiError(422, "repo=owner/name is required");
    const [owner, repo] = parts.map(encodeURIComponent);
    const u = await prisma.user.findUnique({ where: { id: user.id } });
    const token = u?.githubTokenEncrypted ? decryptSecret(u.githubTokenEncrypted) : null;
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/branches?per_page=100`, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.github+json" } });
    if (!res.ok) throw new ApiError(502, `GitHub API error ${res.status}`);
    const data = await res.json();
    return json({ branches: data.map((b: any) => ({ name: b.name, sha: b.commit?.sha })) });
  } catch (e) { return errorResponse(e); }
}
