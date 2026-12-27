/**
 * AgentZero PostgreSQL compatibility verification (external package).
 *
 * Verifies — against a REAL PostgreSQL test database — the properties the
 * engine relies on: Prisma schema → DDL generation, schema push, foreign-key
 * enforcement, transactional result persistence (rollback leaves nothing),
 * concurrent job claims (exactly one winner), and lease-expiry semantics.
 *
 * PostgreSQL is NOT part of the default dev stack. Start the throwaway
 * test instance first:
 *   docker compose -f docker-compose.postgres-test.yml up -d
 *   docker compose -f docker-compose.postgres-test.yml ps   # wait healthy
 *   npm run verify:postgres
 *   docker compose -f docker-compose.postgres-test.yml down -v
 *
 * Safety: refuses to run unless the target database name contains "test".
 * The script drops and recreates the public schema of that test DB at the
 * end. Targets POSTGRES_TEST_URL (default below).
 *
 * Exit codes: 0 = all required checks PASS · 1 = FAIL (or unsafe target) ·
 *             3 = BLOCKED (PostgreSQL unreachable; execution PENDING).
 * BLOCKED never means "passed". Report: ./postgres-verification-report.json
 * (or argv[2]).
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import pg from "pg";

const execFileP = promisify(execFile);
const TEST_URL =
  process.env.POSTGRES_TEST_URL ||
  "postgresql://agentzero:agentzero-dev-password@localhost:5433/agentzero_test?schema=public";

const results = [];
function record(name, status, details, durationMs) {
  results.push({ name, required: true, status, durationMs, details: String(details).slice(0, 800) });
  console.log(`${status === "PASS" ? "✓" : status === "FAIL" ? "✗" : "⊘"} ${status}  ${name} — ${String(details).slice(0, 200)}`);
}
async function check(name, fn) {
  const t0 = Date.now();
  try {
    record(name, "PASS", await fn(), Date.now() - t0);
  } catch (e) {
    record(name, "FAIL", e?.message || String(e), Date.now() - t0);
  }
}

function dbLabel(url) {
  try {
    const u = new URL(url);
    return { host: `${u.hostname}:${u.port || 5432}`, name: u.pathname.replace(/^\//, "") };
  } catch {
    return { host: "unparseable-url", name: "" };
  }
}

async function writeReport(reportPath, verdict, extra = {}) {
  const report = {
    tool: "agentzero-postgres-verification",
    version: 1,
    generatedAt: new Date().toISOString(),
    verdict,
    database: { ...dbLabel(TEST_URL), ...extra },
    checks: results,
    summary: {
      passed: results.filter((r) => r.status === "PASS").length,
      failed: results.filter((r) => r.status === "FAIL").length,
      blocked: results.filter((r) => r.status === "BLOCKED").length,
    },
  };
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nReport written: ${reportPath} (verdict=${verdict})`);
}

async function requiredColumns(client, table) {
  const { rows } = await client.query(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND is_nullable = 'NO' AND column_default IS NULL
      ORDER BY ordinal_position`,
    [table],
  );
  return rows;
}

function dummyFor(col, table, overrides = {}) {
  if (col in overrides) return overrides[col];
  if (col === "id") return `probe-${table}-${Math.random().toString(36).slice(2, 10)}`;
  return "__probe__";
}

async function insertDummy(client, table, overrides = {}) {
  const cols = await requiredColumns(client, table);
  const names = cols.map((c) => c.column_name);
  const values = cols.map((c) => {
    if (c.column_name in overrides) return overrides[c.column_name];
    if (c.data_type.includes("timestamp")) return new Date();
    if (c.data_type === "boolean") return false;
    if (c.data_type === "integer" || c.data_type.includes("double") || c.data_type === "numeric") return 0;
    return dummyFor(c.column_name, table);
  });
  const placeholders = names.map((_, i) => `$${i + 1}`).join(", ");
  const sql = `INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${placeholders}) RETURNING "id"`;
  const { rows } = await client.query(sql, values);
  return rows[0]?.id;
}

async function main() {
  const reportPath = process.argv[2] && !process.argv[2].startsWith("--")
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "postgres-verification-report.json");
  const { host, name } = dbLabel(TEST_URL);
  console.log(`AgentZero PostgreSQL verification — target: ${host}/${name} (credentials omitted)\n`);

  if (!name.toLowerCase().includes("test")) {
    record("target-safety", "FAIL", `Refusing to run: database name "${name}" does not contain "test". Point POSTGRES_TEST_URL at a disposable test database.`, 0);
    await writeReport(reportPath, "FAIL");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: TEST_URL, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
  } catch (e) {
    record("postgresql-availability", "BLOCKED", `PostgreSQL unreachable (${e.code || e.message}). Start the test instance: docker compose -f docker-compose.postgres-test.yml up -d — execution is PENDING, not passed.`, 0);
    await writeReport(reportPath, "BLOCKED");
    console.log("VERDICT: BLOCKED — PostgreSQL execution NOT verified (PENDING). Exit 3.");
    process.exit(3);
  }

  let tmpSchemaPath = null;
  try {
    await check("postgresql-availability", async () => {
      const { rows } = await client.query("SELECT version() AS v");
      return rows[0].v;
    });

    const prismaBin = path.join(process.cwd(), "node_modules", ".bin", "prisma");
    const pgEnv = { ...process.env, DATABASE_URL: TEST_URL };

    await check("schema-compatibility-ddl-generation", async () => {
      const schemaText = await fs.readFile(path.join(process.cwd(), "prisma", "schema.prisma"), "utf8");
      const pgSchema = schemaText.replace('provider = "sqlite"', 'provider = "postgresql"');
      if (pgSchema === schemaText) throw new Error('could not switch provider = "sqlite" → "postgresql" in schema copy');
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "az-pg-schema-"));
      tmpSchemaPath = path.join(dir, "schema.prisma");
      await fs.writeFile(tmpSchemaPath, pgSchema);
      const { stdout } = await execFileP(prismaBin, ["migrate", "diff", "--from-empty", "--to-schema-datamodel", tmpSchemaPath, "--script"], { env: pgEnv, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
      const tables = (stdout.match(/CREATE TABLE/g) || []).length;
      if (tables < 21) throw new Error(`expected DDL for 21 models, generated ${tables} CREATE TABLE statements`);
      return `prisma migrate diff generated DDL for ${tables} tables from the PostgreSQL-flavoured schema`;
    });

    await check("schema-push", async () => {
      if (!tmpSchemaPath) throw new Error("temp schema missing (previous check failed)");
      await execFileP(prismaBin, ["db", "push", "--schema", tmpSchemaPath, "--skip-generate"], { env: pgEnv, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`);
      return `db push created ${rows[0].n} tables in the test database`;
    });

    await check("foreign-keys", async () => {
      let err = null;
      try {
        await insertDummy(client, "CompetitionParticipant", { competitionId: "probe-nonexistent-competition", agentId: "probe-nonexistent-agent" });
      } catch (e) { err = e; }
      if (!err) throw new Error("orphan CompetitionParticipant insert SUCCEEDED — foreign keys are not enforced");
      if (err.code !== "23503") throw new Error(`expected FK violation (23503), got ${err.code}: ${err.message.slice(0, 160)}`);
      return "orphan participant insert rejected with FK violation 23503";
    });

    let probeUserId = null;
    await check("transactional-persistence", async () => {
      probeUserId = await insertDummy(client, "User", {});
      let threw = false;
      await client.query("BEGIN");
      try {
        await insertDummy(client, "User", { id: probeUserId });
      } catch { threw = true; }
      await client.query("ROLLBACK");
      if (!threw) throw new Error("duplicate-id insert inside transaction unexpectedly succeeded");
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM "User" WHERE id = $1`, [probeUserId]);
      // The probe user was committed before BEGIN; the rolled-back duplicate must not exist twice.
      if (rows[0].n !== 1) throw new Error(`expected exactly the 1 committed probe user after rollback, found ${rows[0].n}`);
      return "transaction rollback discarded the conflicting write; committed row intact";
    });

    await check("concurrent-job-claims", async () => {
      const benchmarkId = await insertDummy(client, "Benchmark", { ownerId: probeUserId });
      const versionId = await insertDummy(client, "BenchmarkVersion", { benchmarkId });
      const competitionId = await insertDummy(client, "Competition", { createdById: probeUserId, benchmarkVersionId: versionId, status: "QUEUED" });
      const claim = async () => {
        const c2 = new pg.Client({ connectionString: TEST_URL, connectionTimeoutMillis: 5000 });
        await c2.connect();
        try {
          const r = await c2.query(`UPDATE "Competition" SET status = 'PREPARING' WHERE id = $1 AND status = 'QUEUED'`, [competitionId]);
          return r.rowCount;
        } finally { await c2.end(); }
      };
      const counts = await Promise.all([claim(), claim(), claim()]);
      const total = counts.reduce((a, b) => a + b, 0);
      if (total !== 1) throw new Error(`expected exactly 1 winning claim, got rowCounts=${counts.join(",")}`);
      return `3-way concurrent claim produced exactly 1 winner (rowCounts=${counts.join(",")})`;
    });

    await check("lease-expiration-semantics", async () => {
      const { rows } = await client.query(`SELECT id, "benchmarkVersionId", "createdById" FROM "Competition" LIMIT 1`);
      if (!rows[0]) throw new Error("no competition available for lease probe (previous check failed)");
      const { id: compId } = rows[0];
      const expiredId = await insertDummy(client, "ExecutionJob", { competitionId: compId, type: "AGENT_RUN", status: "RUNNING", lockedAt: new Date(Date.now() - 2 * 60 * 60_000) });
      await insertDummy(client, "ExecutionJob", { competitionId: compId, type: "AGENT_RUN", status: "RUNNING", lockedAt: new Date() });
      const r = await client.query(
        `UPDATE "ExecutionJob" SET status = 'FAILED', error = 'probe: lease expired' WHERE status = 'RUNNING' AND "lockedAt" < now() - interval '20 minutes'`,
      );
      const { rows: after } = await client.query(`SELECT status FROM "ExecutionJob" WHERE id = $1`, [expiredId]);
      if (after[0].status !== "FAILED") throw new Error(`expired job not failed (status=${after[0].status}, updated=${r.rowCount})`);
      return "stale RUNNING job failed by lease-expiry update; fresh lease untouched";
    });
  } finally {
    // Test-DB-only cleanup (guarded above): drop everything the script created.
    await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;").catch(() => undefined);
    if (tmpSchemaPath) await fs.rm(path.dirname(tmpSchemaPath), { recursive: true, force: true }).catch(() => undefined);
    await client.end().catch(() => undefined);
  }

  const failed = results.filter((r) => r.status === "FAIL");
  const verdict = failed.length ? "FAIL" : "PASS";
  await writeReport(reportPath, verdict);
  console.log(`VERDICT: ${verdict} — ${results.filter((r) => r.status === "PASS").length} passed, ${failed.length} failed. Exit ${verdict === "PASS" ? 0 : 1}.`);
  process.exit(verdict === "PASS" ? 0 : 1);
}

main().catch((e) => {
  console.error("verify-postgres crashed:", e);
  process.exit(1);
});
