import { prisma } from "@/lib/db";
import { getCurrentUser, requireUser, ApiError } from "@/lib/auth";
import { audit, clientIp, errorResponse, json, paginationMeta, parsePagination } from "@/lib/http";
import { parseBody, benchmarkSchema } from "@/lib/validation";
import { resolveTemplateDir } from "@/lib/runner";
import { canSubmitBenchmarks } from "@/lib/beta";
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
    return json({ benchmarks: rows.map((b) => { const v = b.versions[0]; const { hiddenTestFilesJson, ...vSafe } = v ?? ({} as any); return { ...b, versions: undefined, currentVersion: v ? { ...vSafe, hiddenTestCount: (JSON.parse(hiddenTestFilesJson || "[]") as string[]).length } : null }; }), pagination: paginationMeta(total, page, pageSize) });
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(); requireUser(user);
    if (!canSubmitBenchmarks(user)) {
      await audit(user.id, "beta.benchmark_create_denied", "User", user.id, { role: user.role }, clientIp(req));
      throw new ApiError(403, "Benchmark submission is restricted in beta mode", "BETA_RESTRICTED");
    }
    const body = parseBody(benchmarkSchema, await req.json().catch(() => ({})));
    // Validate the template directory exists (local templates) before accepting.
    {
      let templateDir: string;
      try { templateDir = resolveTemplateDir(body.repoPath); }
      catch { throw new ApiError(422, `Invalid benchmark repoPath: ${body.repoPath}`, "INVALID_TEMPLATE"); }
      const stat = await fs.stat(templateDir).catch(() => null);
      if (!stat?.isDirectory() || templateDir === resolveTemplateDir(".")) {
        if (body.repoUrl) throw new ApiError(422, "Remote git benchmark templates are not yet supported. Provide a local template directory under SAMPLE_BENCHMARK_ROOT (see sample-benchmarks/).", "REMOTE_TEMPLATES_UNSUPPORTED");
        throw new ApiError(422, `Benchmark template directory not found under sample-benchmark root: ${body.repoPath}`, "TEMPLATE_NOT_FOUND");
      }
      const mustExist = async (rel: string) => {
        try { await fs.access(`${templateDir}/${rel}`); return true; } catch { return false; }
      };
      if (!(await mustExist("tests/visible"))) throw new ApiError(422, "Benchmark template must contain tests/visible/ with the visible test suites.", "TEMPLATE_INVALID");
      for (const f of body.visibleTestFiles || []) if (!(await mustExist(`tests/visible/${f.split("/").pop()}`))) throw new ApiError(422, `Declared visible test file not found in template: ${f}`, "TEMPLATE_INVALID");
      for (const f of body.regressionTestFiles || []) if (!(await mustExist(`tests/regression/${f.split("/").pop()}`))) throw new ApiError(422, `Declared regression test file not found in template: ${f}`, "TEMPLATE_INVALID");
      for (const f of body.hiddenTestFiles || []) if (!(await mustExist(`tests/hidden/${f.split("/").pop()}`))) throw new ApiError(422, `Declared hidden test file not found in template: ${f}`, "TEMPLATE_INVALID");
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
