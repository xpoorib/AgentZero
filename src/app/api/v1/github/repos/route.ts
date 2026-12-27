import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";

export async function GET() {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const u = await prisma.user.findUnique({ where: { id: user.id } });
    const token = u?.githubTokenEncrypted ? decryptSecret(u.githubTokenEncrypted) : null;
    if (!token) throw new ApiError(409, "GitHub is not connected for this account. Use manual repository entry, or connect GitHub OAuth (set GITHUB_CLIENT_ID/GITHUB_CLIENT_SECRET on the server).", "GITHUB_NOT_CONNECTED");
    const res = await fetch("https://api.github.com/user/repos?per_page=100&sort=updated", { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } });
    if (!res.ok) throw new ApiError(502, `GitHub API error ${res.status}`, "GITHUB_ERROR");
    const repos = await res.json();
    return json({ repositories: repos.map((r: any) => ({ id: r.id, owner: r.owner.login, name: r.name, fullName: r.full_name, url: r.html_url, defaultBranch: r.default_branch, description: r.description, language: r.language, private: r.private })) });
  } catch (e) { return errorResponse(e); }
}
