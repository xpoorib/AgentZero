import { z } from "zod";
import { ApiError } from "./auth";

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiError(422, `Validation failed: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`, "VALIDATION");
  }
  return result.data;
}

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
  name: z.string().min(1).max(120).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

export const AGENT_KINDS = ["OPENAI_COMPATIBLE", "ANTHROPIC", "GEMINI", "CUSTOM_HTTP", "CLI", "MANUAL_PATCH", "REFERENCE_DEMO", "NOOP_DEMO"] as const;

export const agentSchema = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(AGENT_KINDS),
  provider: z.string().max(120).optional(),
  model: z.string().max(200).optional(),
  baseUrl: z.string().url().optional().or(z.literal("")),
  endpointUrl: z.string().url().optional().or(z.literal("")),
  command: z.string().max(1000).optional(),
  patchText: z.string().max(200_000).optional(),
  apiKey: z.string().max(500).optional(),
  systemPrompt: z.string().max(8000).optional(),
  languages: z.array(z.string().max(40)).max(20).optional(),
});

export const BENCHMARK_CATEGORIES = ["BUG_FIX", "FEATURE", "REFACTOR", "TEST_GEN", "PERFORMANCE", "SECURITY", "DOCS"] as const;
export const DIFFICULTIES = ["EASY", "MEDIUM", "HARD", "EXPERT"] as const;

export const benchmarkSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(120).regex(/^[a-z0-9-]+$/, "slug must be lowercase letters, digits, hyphens"),
  description: z.string().min(1).max(5000),
  category: z.enum(BENCHMARK_CATEGORIES),
  difficulty: z.enum(DIFFICULTIES).default("MEDIUM"),
  language: z.string().min(1).max(60).default("TypeScript"),
  taskInstructions: z.string().min(1).max(20000),
  expectedBehavior: z.string().max(10000).optional(),
  setupInstructions: z.string().max(10000).optional(),
  repoPath: z.string().min(1).max(500),
  repoUrl: z.string().url().optional().or(z.literal("")),
  targetBranch: z.string().max(120).default("main"),
  startingCommit: z.string().max(120).optional(),
  timeLimitSec: z.number().int().min(10).max(7200).default(300),
  visibleTestFiles: z.array(z.string().max(200)).max(50).optional(),
  hiddenTestFiles: z.array(z.string().max(200)).max(50).optional(),
  regressionTestFiles: z.array(z.string().max(200)).max(50).optional(),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).default("PUBLIC"),
});

export const competitionSchema = z.object({
  name: z.string().min(1).max(200),
  benchmarkVersionId: z.string().min(1),
  repositoryId: z.string().optional(),
  agentIds: z.array(z.string().min(1)).min(1).max(20),
});

export const repositorySchema = z.object({
  url: z.string().url(),
  defaultBranch: z.string().max(120).optional(),
  selectedBranch: z.string().max(120).optional(),
});

export const apiKeySchema = z.object({
  name: z.string().min(1).max(80),
  expiresInDays: z.number().int().min(1).max(3650).optional(),
});

// Competition state machine (§9). Transitions not listed here are rejected.
export const COMPETITION_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ["QUEUED", "CANCELLED"],
  QUEUED: ["PREPARING", "CANCELLED"],
  PREPARING: ["RUNNING", "FAILED", "CANCELLED"],
  RUNNING: ["EVALUATING", "FAILED", "CANCELLED"],
  EVALUATING: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function assertCompetitionTransition(from: string, to: string) {
  const allowed = COMPETITION_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ApiError(409, `Invalid competition transition ${from} → ${to}`, "INVALID_TRANSITION");
  }
}

export function assertStatusTransition(from: string, to: string, label = "Resource") {
  const allowed: Record<string, string[]> = {
    PENDING: ["RUNNING", "CANCELLED"],
    RUNNING: ["EVALUATING", "SCORED", "FAILED", "TIMEOUT", "INFRA_ERROR", "CANCELLED"],
    EVALUATING: ["SCORED", "FAILED", "TIMEOUT", "INFRA_ERROR"],
    QUEUED: ["PREPARING", "CANCELLED"],
    PREPARING: ["RUNNING", "FAILED", "CANCELLED"],
    DRAFT: ["QUEUED", "CANCELLED"],
    FAILED: [],
    COMPLETED: [],
    CANCELLED: [],
  };
  if (!(allowed[from] ?? []).includes(to)) {
    throw new ApiError(409, `Invalid ${label} transition ${from} → ${to}`, "INVALID_TRANSITION");
  }
}
