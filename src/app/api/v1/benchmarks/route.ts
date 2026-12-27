import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json, paginationMeta, parsePagination } from "@/lib/http";
import { parseBody, benchmarkSchema } from "@/lib/validation";
import { resolveTemplateDir } from "@/lib/runner";
import fs from "node:fs/promises";

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    const url = new URL(req.url);
    const { page, pageSize, skip } = parsePagination(req);
    const where: any = {};
    if (url.searchParams.get("category")) where.category = url.searchParams.get("category");
    if (url.searchParams.get("language")) where.language = url.searchParams.get("language");
    if (url.searchParams.get("difficulty")) where.difficulty = url.searchParams.get("difficulty");
    const [total, rows] = await prisma.$transaction([
      prisma.benchmark.count({ where: { ...where, OR: [{ visibility: "PUBLIC" }, ...(user ? [{ ownerId: user.id }] : [])] } }),
      prisma.benchmark.findMany({
        where: { ...where, OR: [{ visibility: "PUBLIC" }, ...(user ? [{ ownerId: user.id }] : [])] },
        include: { versions: { orderBy: { createdAt: "desc" }, take: 1 } },
        orderBy: { createdAt: "desc" }, skip, take: pageSize,
      }),
    ]);
    return json({ benchmarks: rows.map((b) => ({ ...b, versions: undefined, currentVersion: b.versions[0] ?? null })), pagination: paginationMeta(total, page, pageSize) });
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    const body = parseBody(benchmarkSchema, await req.json().catch(() => ({})));
    // Validate the template directory exists (local templates) before accepting.
    if (!body.repoUrl) {
      try { await fs.access(resolveTemplateDir(body.repoPath)); }
      catch { throw new ApiError(422, `Benchmark template directory not found under sample-benchmark root: ${body.repoPath}`, "TEMPLATE_NOT_FOUND"); }
    }
    const existing = await prisma.benchmark.findUnique({ where: { slug: body.slug } });
    if (existing) throw new ApiError(409, "A benchmark with this slug already exists", "CONFLICT");
    const benchmark = await prisma.benchmark.create({
      data: {
        slug: body.slug, name: body.name, description: body.description, category: body.category,
        difficulty: body.difficulty, language: body.language, visibility: body.visibility, ownerId: user.id,
        versions: {
          create: {
            version: "1.0.0", repoPath: body.repoPath, repoUrl: body.repoUrl || null,
            targetBranch: body.targetBranch, startingCommit: body.startingCommit || null,
            taskInstructions: body.taskInstructions, expectedBehavior: body.expectedBehavior || "",
            setupInstructions: body.setupInstructions || "", timeLimitSec: body.timeLimitSec,
            visibleTestFilesJson: JSON.stringify(body.visibleTestFiles || []),
            hiddenTestFilesJson: JSON.stringify(body.hiddenTestFiles || []),
            regressionTestFilesJson: JSON.stringify(body.regressionTestFiles || []),
          },
        },
      },
      include: { versions: true },
    });
    await audit(user.id, "benchmark.create", "Benchmark", benchmark.id, { slug: body.slug }, clientIp(req));
    return json({ benchmark }, 201);
  } catch (e) { return errorResponse(e); }
}
