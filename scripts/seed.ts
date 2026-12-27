// Idempotent seed: the bundled sample benchmark + system demonstration agents.
// Run: npm run db:push && npm run db:seed
//
// A demo login user is created ONLY when SEED_DEMO_USER=true (local dev).
// Never enable that on a public deployment. An admin can be bootstrapped with
// ADMIN_EMAIL / ADMIN_PASSWORD.
import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { createClient } from "@libsql/client";
import crypto from "node:crypto";

try { (process as any).loadEnvFile?.(); } catch { /* env provided by shell/CI */ }

const dbUrl = process.env.DATABASE_URL || "file:./dev.db";
const adapter = new PrismaLibSql({ url: dbUrl.startsWith("file:") ? dbUrl : `file:${dbUrl}` });
const prisma = new PrismaClient({ adapter });
void createClient;

function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

async function main() {
  // --- Sample benchmark -----------------------------------------------------
  const benchmark = await prisma.benchmark.upsert({
    where: { slug: "fix-broken-calculator" },
    create: {
      slug: "fix-broken-calculator",
      name: "Fix Broken Calculator",
      description:
        "A TypeScript calculator library with four documented bugs: division by zero is silently swallowed, divide() drops signs, divide() does not round to 10 decimal places, and subtract() swaps its operands. Agents must fix the source without breaking the behaviour that already works. Evaluation uses visible tests, hidden edge-case tests (different inputs), and a regression suite that passes on the original code.",
      category: "BUG_FIX",
      difficulty: "EASY",
      language: "TypeScript",
      visibility: "PUBLIC",
      versions: {
        create: {
          version: "1.0.0",
          repoPath: "calculator",
          targetBranch: "main",
          startingCommit: "sample",
          taskInstructions:
            "Fix src/calculator.ts so that: (1) divide(a, 0) throws a RangeError for any numerator; (2) divide preserves signs — divide(-6,2)=-3, divide(6,-2)=-3, divide(-6,-2)=3; (3) divide rounds results to 10 decimal places — divide(1,3)=0.3333333333, divide(2,3)=0.6666666667; (4) subtract(a,b) returns a-b. Do not break add, multiply, sumAll, or exact divisions. Do not modify the tests.",
          expectedBehavior:
            "All visible tests pass; divide-by-zero throws RangeError; signs preserved; results rounded to 10 decimal places; subtract(a,b)=a-b.",
          setupInstructions: "No dependencies. The runner transpiles src/*.ts to ESM and runs node --test.",
          timeLimitSec: 300,
          visibleTestFilesJson: JSON.stringify(["visible.test.mjs"]),
          hiddenTestFilesJson: JSON.stringify(["hidden.test.mjs"]),
          regressionTestFilesJson: JSON.stringify(["regression.test.mjs"]),
          resourceLimitsJson: JSON.stringify({ cpu: 1, memoryMb: 512 }),
        },
      },
    },
    update: {},
    include: { versions: true },
  });
  console.log(`benchmark: ${benchmark.slug} (${benchmark.id})`);

  // --- System demonstration agents (ownerless, labelled isDemo) ----------
  const demoAgents = [
    { name: "Reference Solver (Demo)", kind: "REFERENCE_DEMO", provider: "AgentZero Demo", model: "reference-fix-sample-only", description: "Built-in demonstration agent with a hardcoded fix for the sample benchmark only. Real execution, not a model." },
    { name: "Baseline No-Op (Demo)", kind: "NOOP_DEMO", provider: "AgentZero Demo", model: "no-changes-control", description: "Demonstration control agent that makes no changes, so you can see a genuine test failure scored." },
  ];
  for (const a of demoAgents) {
    const existing = await prisma.agent.findFirst({ where: { kind: a.kind, ownerId: null, name: a.name } });
    if (!existing) {
      await prisma.agent.create({
        data: { name: a.name, kind: a.kind, provider: a.provider, model: a.model, isDemo: true, languagesJson: JSON.stringify(["TypeScript"]) },
      });
      console.log(`demo agent: ${a.name}`);
    }
  }

  // --- Optional demo / admin users (local dev only) -------------------------
  if (process.env.SEED_DEMO_USER === "true") {
    const email = "demo@agentzero.dev";
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, name: "Demo User", passwordHash: hashPassword("demo-agentzero"), profile: { create: { bio: "Local demo account created by scripts/seed.mjs (SEED_DEMO_USER=true). Never use on a public deployment." } } },
      update: {},
    });
    console.log(`demo user: ${email} / demo-agentzero  (id ${user.id})`);
  }
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    await prisma.user.upsert({
      where: { email: process.env.ADMIN_EMAIL },
      create: { email: process.env.ADMIN_EMAIL, name: "Administrator", role: "ADMIN", passwordHash: hashPassword(process.env.ADMIN_PASSWORD), profile: { create: {} } },
      update: { role: "ADMIN" },
    });
    console.log(`admin user: ${process.env.ADMIN_EMAIL}`);
  }
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
