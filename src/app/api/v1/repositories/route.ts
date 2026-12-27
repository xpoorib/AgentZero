import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json, paginationMeta, parsePagination } from "@/lib/http";
import { parseBody, repositorySchema } from "@/lib/validation";

function parseGithubUrl(url: string): { owner: string; name: string } | null {
  const m = url.match(/github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?\/?$/) || url.match(/^([^/]+)\/([^/]+)$/);
  if (!m) return null;
  return { owner: m[1], name: m[2] };
}

async function verifyRepo(owner: string, name: string) {
  // Best-effort metadata when a token is configured; never blocks manual entry.
  try {
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { headers: { accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const { page, pageSize, skip } = parsePagination(req);
    const where = user.role === "ADMIN" ? {} : { ownerId: user.id };
    const [total, rows] = await prisma.$transaction([
      prisma.repository.count({ where }),
      prisma.repository.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: pageSize, include: { connections: { where: { userId: user.id }, select: { id: true, userId: true, repositoryId: true, selectedBranch: true, status: true, createdAt: true, updatedAt: true } } } }),
    ]);
    return json({ repositories: rows, pagination: paginationMeta(total, page, pageSize) });
  } catch (e) { return errorResponse(e); }
}

async function connect(req: Request) {
  const user = await getCurrentUser(); requireUser(user);
  const body = parseBody(repositorySchema, await req.json().catch(() => ({})));
  const parsed = parseGithubUrl(body.url);
  if (!parsed) throw new ApiError(422, "Could not parse repository URL. Use https://github.com/owner/repo", "INVALID_URL");
  const meta: any = await verifyRepo(parsed.owner, parsed.name);
  const repo = await prisma.repository.upsert({
    where: { owner_name: { owner: parsed.owner, name: parsed.name } },
    create: {
      ownerId: user.id, owner: parsed.owner, name: parsed.name, fullName: `${parsed.owner}/${parsed.name}`,
      url: `https://github.com/${parsed.owner}/${parsed.name}`,
      defaultBranch: body.defaultBranch || meta?.default_branch || "main",
      description: meta?.description || null, language: meta?.language || null,
      isPrivate: !!meta?.private, source: meta ? "GITHUB_OAUTH" : "MANUAL",
      githubId: meta?.id ? String(meta.id) : body.url,
    },
    update: {},
  });
  const connection = await prisma.repositoryConnection.upsert({
    where: { userId_repositoryId: { userId: user.id, repositoryId: repo.id } },
    create: { userId: user.id, repositoryId: repo.id, selectedBranch: body.selectedBranch || body.defaultBranch || repo.defaultBranch, status: meta ? "CONNECTED" : "CONNECTED" },
    update: { selectedBranch: body.selectedBranch || body.defaultBranch || repo.defaultBranch, status: "CONNECTED" },
  });
  await audit(user.id, "repository.connect", "Repository", repo.id, { fullName: repo.fullName, verified: !!meta }, clientIp(req));
  return json({ repository: repo, connection }, 201);
}

export async function POST(req: Request) { try { return await connect(req); } catch (e) { return errorResponse(e); } }
