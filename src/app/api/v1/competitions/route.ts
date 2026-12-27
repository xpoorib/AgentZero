import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError, assertCanAccessOwned } from "@/lib/auth";
import { audit, clientIp, errorResponse, json, paginationMeta, parsePagination } from "@/lib/http";
import { parseBody, competitionSchema } from "@/lib/validation";
import { emitEvent, processQueue } from "@/lib/engine";
import { canCreateCompetitions } from "@/lib/beta";

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    const { page, pageSize, skip } = parsePagination(req);
    const url = new URL(req.url);
    const where: any = {};
    if (url.searchParams.get("status")) where.status = url.searchParams.get("status");
    if (url.searchParams.get("mine") === "true") { if (!user) return json({ competitions: [], pagination: paginationMeta(0, page, pageSize) }); where.createdById = user.id; }
    const [total, rows] = await prisma.$transaction([
      prisma.competition.count({ where }),
      prisma.competition.findMany({
        where, orderBy: { createdAt: "desc" }, skip, take: pageSize,
        include: { benchmarkVersion: { include: { benchmark: true } }, participants: { include: { agent: { select: { id: true, name: true, kind: true, isDemo: true } }, evaluation: true } } },
      }),
    ]);
    return json({ competitions: rows, pagination: paginationMeta(total, page, pageSize) });
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    if (!canCreateCompetitions(user)) {
      await audit(user.id, "beta.competition_create_denied", "User", user.id, { role: user.role }, clientIp(req));
      throw new ApiError(403, "Competition creation is restricted in beta mode", "BETA_RESTRICTED");
    }
    const body = parseBody(competitionSchema, await req.json().catch(() => ({})));
    const version = await prisma.benchmarkVersion.findUnique({ where: { id: body.benchmarkVersionId }, include: { benchmark: true } });
    if (!version) throw new ApiError(404, "Benchmark version not found");
    if (version.benchmark.visibility === "PRIVATE" && version.benchmark.ownerId !== user.id && user.role !== "ADMIN") throw new ApiError(403, "Benchmark is private");
    if (new Set(body.agentIds).size !== body.agentIds.length) throw new ApiError(422, "Duplicate agents selected — each agent can participate only once per competition", "DUPLICATE_AGENTS");
    const agents = await prisma.agent.findMany({ where: { id: { in: body.agentIds } } });
    if (agents.length !== body.agentIds.length) throw new ApiError(422, "One or more agents do not exist or are not available to you");
    for (const a of agents) if (a.ownerId) assertCanAccessOwned(user, a.ownerId);
    let repositoryId: string | null = null;
    if (body.repositoryId) {
      const repo = await prisma.repository.findUnique({ where: { id: body.repositoryId } });
      if (!repo) throw new ApiError(404, "Repository not found");
      assertCanAccessOwned(user, repo.ownerId);
      repositoryId = repo.id;
    }
    const anyDemo = agents.some((a) => a.isDemo);
    const competition = await prisma.competition.create({
      data: {
        name: body.name, createdById: user.id, benchmarkVersionId: body.benchmarkVersionId,
        repositoryId, source: user.role === "ADMIN" && !anyDemo ? "OFFICIAL" : anyDemo ? "DEMONSTRATION" : "COMMUNITY",
        participants: { create: body.agentIds.map((agentId) => ({ agentId })) },
      },
      include: { participants: { include: { agent: { select: { id: true, name: true, kind: true, provider: true, model: true, isDemo: true } } } } },
    });
    await emitEvent(competition.id, null, "competition.created", "DRAFT", `Competition "${body.name}" created with ${body.agentIds.length} participant(s).`, {});
    await audit(user.id, "competition.create", "Competition", competition.id, { agents: body.agentIds.length }, clientIp(req));
    return json({ competition }, 201);
  } catch (e) { return errorResponse(e); }
}
