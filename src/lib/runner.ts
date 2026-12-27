import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

/**
 * Execution backends (§8).
 *
 * - `docker`  : disposable container, `--network none`, CPU/memory caps,
 *               workspace bind-mounted read-write only inside the sandbox,
 *               no host env, no host credentials, auto-removed.
 * - `local`   : per-participant temp workspace with scrubbed environment and
 *               hard timeouts. Honest label: this is NOT container isolation —
 *               never present it as equivalent to Docker in production.
 * - `mock`    : no code runs at all; evaluation results are NULL.
 *
 * The mode actually used for every run is recorded on the Competition row and
 * shown in reports. "auto" picks docker when the daemon is reachable.
 */

export type RunnerMode = "docker" | "local" | "mock";

export function workspaceRoot(): string {
  return process.env.AGENTZERO_WORKSPACE_ROOT || path.join(os.tmpdir(), "agentzero-workspaces");
}

export function sampleBenchmarkRoot(): string {
  return process.env.SAMPLE_BENCHMARK_ROOT || path.join(process.cwd(), "sample-benchmarks");
}

/** Resolve a benchmark template directory, refusing path traversal. */
export function resolveTemplateDir(repoPath: string): string {
  const root = path.resolve(sampleBenchmarkRoot());
  const resolved = path.resolve(root, repoPath);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`Benchmark repoPath escapes the sample-benchmark root: ${repoPath}`);
  }
  return resolved;
}

export async function dockerAvailable(): Promise<boolean> {
  try {
    await execFileP("docker", ["version", "--format", "{{.Server.Version}}"], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

let warnedLocal = false;
export async function resolveRunnerMode(): Promise<RunnerMode> {
  const requested = (process.env.RUNNER_MODE || "auto").toLowerCase();
  if (requested === "docker") return "docker";
  if (requested === "mock") return "mock";
  if (requested === "local") {
    warnLocalOnce("RUNNER_MODE=local");
    return "local";
  }
  const mode = (await dockerAvailable()) ? "docker" : "local";
  if (mode === "local") warnLocalOnce("RUNNER_MODE=auto and no Docker daemon reachable");
  return mode;
}

function warnLocalOnce(reason: string) {
  if (warnedLocal) return;
  warnedLocal = true;
  console.warn(`[agentzero] WARNING: using the LOCAL workspace runner (${reason}). Local mode is process isolation only — untrusted agent/test code executes with the app user's privileges. Use RUNNER_MODE=docker for any deployment running untrusted benchmarks/agents.`);
}

/** Sandbox image is operator-controlled only (never benchmark/DB-controlled). */
export function sandboxImage(): string {
  return process.env.AGENTZERO_SANDBOX_IMAGE || "node:22-alpine";
}

function clampLimits(limits?: { cpu?: number; memoryMb?: number }) {
  const cpuRaw = limits?.cpu ?? 1;
  const memRaw = limits?.memoryMb ?? 512;
  return {
    cpu: Math.min(4, Math.max(0.1, Number.isFinite(cpuRaw) ? cpuRaw : 1)),
    memoryMb: Math.min(4096, Math.max(64, Math.round(Number.isFinite(memRaw) ? memRaw : 512))),
  };
}

export interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

const MAX_OUTPUT = 200_000;
function cap(s: string) {
  return s.length > MAX_OUTPUT ? s.slice(0, MAX_OUTPUT) + "\n…[output truncated]" : s;
}

/** Scrubbed environment: no secrets, no inherited host variables. */
export function sandboxEnv(workspace: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin",
    HOME: path.join(workspace, ".home"),
    TMPDIR: path.join(workspace, ".tmp"),
    NODE_ENV: "test",
    CI: "true",
  };
}

/**
 * Build the `docker run` argv for a sandboxed command. Pure function so the
 * security-relevant flags can be unit-verified without a daemon.
 * `limits.image` is accepted for type compatibility but IGNORED — the image
 * comes only from AGENTZERO_SANDBOX_IMAGE (operator-controlled).
 */
export function buildDockerArgs(
  argv: string[],
  workspace: string,
  limits?: { cpu?: number; memoryMb?: number; image?: string }
): string[] {
  const { cpu, memoryMb } = clampLimits(limits);
  return [
    "run", "--rm", "--network", "none",
    "--cpus", String(cpu),
    "--memory", `${memoryMb}m`,
    "--pids-limit", "128",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges:true",
    "--read-only",
    "--tmpfs", "/tmp:rw,noexec,nosuid,size=64m",
    "-v", `${workspace}:/workspace:rw`,
    "-w", "/workspace",
    sandboxImage(),
    ...argv,
  ];
}

/** Note: `limits.image` is accepted for type compatibility but IGNORED — the sandbox image comes only from AGENTZERO_SANDBOX_IMAGE. */
export async function runCommand(
  argv: string[],
  opts: { cwd: string; timeoutMs: number; runner: RunnerMode; limits?: { cpu?: number; memoryMb?: number; image?: string } }
): Promise<CommandResult> {
  const started = Date.now();
  if (opts.runner === "docker") {
    const dockerArgs = buildDockerArgs(argv, opts.cwd, opts.limits);
    return runProcess("docker", dockerArgs, { cwd: opts.cwd, timeoutMs: opts.timeoutMs, env: process.env });
  }
  if (opts.limits?.cpu) {
    // Best-effort CPU-time ulimit for local test processes (POSIX sh builtin).
    // NOTE: no effective memory cap exists for the local runner — see SECURITY.md.
    const cpuSec = Math.max(1, Math.ceil(opts.limits.cpu));
    return runProcess("sh", ["-c", `ulimit -t ${cpuSec} 2>/dev/null; exec "$@"`, "sh", ...argv], { cwd: opts.cwd, timeoutMs: opts.timeoutMs, env: sandboxEnv(opts.cwd) });
  }
  return runProcess(argv[0], argv.slice(1), { cwd: opts.cwd, timeoutMs: opts.timeoutMs, env: sandboxEnv(opts.cwd) });
}

export async function runShell(
  command: string,
  opts: { cwd: string; timeoutMs: number; runner: RunnerMode }
): Promise<CommandResult> {
  if (opts.runner === "docker") {
    return runCommand(["sh", "-c", command], { cwd: opts.cwd, timeoutMs: opts.timeoutMs, runner: "docker" });
  }
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn("sh", ["-c", command], { cwd: opts.cwd, env: sandboxEnv(opts.cwd), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "", timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs);
    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (err += d.toString()));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout: cap(out), stderr: cap(err), timedOut, durationMs: Date.now() - started });
    });
    child.on("error", () => resolve({ exitCode: null, stdout: cap(out), stderr: cap(err + "\nspawn error"), timedOut, durationMs: Date.now() - started }));
  });
}

function runProcess(
  file: string,
  args: string[],
  opts: { cwd: string; timeoutMs: number; env: NodeJS.ProcessEnv }
): Promise<CommandResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(file, args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      return resolve({ exitCode: null, stdout: "", stderr: "spawn failed", timedOut: false, durationMs: Date.now() - started });
    }
    let out = "", err = "", timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs);
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (err += d.toString()));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout: cap(out), stderr: cap(err), timedOut, durationMs: Date.now() - started });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ exitCode: null, stdout: cap(out), stderr: cap(err + `\nspawn error: ${e.message}`), timedOut, durationMs: Date.now() - started });
    });
  });
}

// ---------------------------------------------------------------------------
// Workspace lifecycle
// ---------------------------------------------------------------------------

export interface SnapshotEntry { path: string; hash: string; content: string }

export async function listFiles(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === ".home" || e.name === ".tmp") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(full, base)));
    else if (e.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

export async function snapshotWorkspace(workspace: string): Promise<Map<string, SnapshotEntry>> {
  const map = new Map<string, SnapshotEntry>();
  for (const rel of await listFiles(workspace)) {
    const full = path.join(workspace, rel);
    try {
      const content = await fs.readFile(full, "utf8");
      map.set(rel, { path: rel, hash: crypto.createHash("sha256").update(content).digest("hex"), content });
    } catch {
      /* binary/unreadable — tracked by presence only */
      map.set(rel, { path: rel, hash: "binary", content: "" });
    }
  }
  return map;
}

export function changedFiles(before: Map<string, SnapshotEntry>, after: Map<string, SnapshotEntry>): string[] {
  const changed: string[] = [];
  for (const [p, entry] of after) {
    const prev = before.get(p);
    if (!prev || prev.hash !== entry.hash) changed.push(p);
  }
  for (const p of before.keys()) if (!after.has(p)) changed.push(p);
  return changed.sort();
}

/**
 * Create an isolated participant workspace from the benchmark template.
 * Hidden tests are NEVER copied in. The agent-visible tree is src/ + README +
 * tests/visible + tests/regression.
 */
export async function createWorkspace(templateDir: string, seed: string): Promise<string> {
  const root = workspaceRoot();
  await fs.mkdir(root, { recursive: true });
  const workspace = path.join(root, `${seed}-${crypto.randomUUID().slice(0, 8)}`);
  await fs.mkdir(path.join(workspace, ".home"), { recursive: true });
  await fs.mkdir(path.join(workspace, ".tmp"), { recursive: true });

  const copyIfExists = async (rel: string) => {
    const src = path.join(templateDir, rel);
    try {
      await fs.access(src);
      // Exclude symlinks entirely: a symlinked template entry must never
      // smuggle host paths into a participant workspace.
      const { lstatSync } = await import("node:fs");
      await fs.cp(src, path.join(workspace, rel), {
        recursive: true,
        filter: (s) => {
          if (s.includes("node_modules") || s.includes(".git")) return false;
          try { return !lstatSync(s).isSymbolicLink(); } catch { return false; }
        },
      });
    } catch {
      /* optional paths */
    }
  };
  await copyIfExists("src");
  await copyIfExists("tests/visible");
  await copyIfExists("tests/regression");
  await copyIfExists("README.md");
  await copyIfExists("package.json");
  return workspace;
}

export async function destroyWorkspace(workspace: string): Promise<void> {
  const root = path.resolve(workspaceRoot());
  const resolved = path.resolve(workspace);
  if (!resolved.startsWith(root)) throw new Error("Refusing to delete workspace outside workspace root");
  await fs.rm(resolved, { recursive: true, force: true });
}

/** Guarded write inside a workspace — path traversal and absolute paths rejected. */
export async function writeWorkspaceFile(workspace: string, relPath: string, content: string): Promise<void> {
  const resolved = path.resolve(workspace, relPath);
  const root = path.resolve(workspace);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error(`Agent attempted to write outside its workspace: ${relPath}`);
  }
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  // Symlink-aware check: a symlinked intermediate directory must not smuggle
  // the write outside the workspace.
  const realRoot = await fs.realpath(workspace);
  const realParent = await fs.realpath(path.dirname(resolved));
  if (realParent !== realRoot && !realParent.startsWith(realRoot + path.sep)) {
    throw new Error(`Agent attempted to write outside its workspace via symlink: ${relPath}`);
  }
  await fs.writeFile(resolved, content, "utf8");
}

/** Apply a unified diff with `git apply` inside the workspace (init on demand). */
export async function applyUnifiedPatch(workspace: string, patchText: string): Promise<void> {
  if (/^new file mode 120000$/m.test(patchText) || /^old mode 120000$/m.test(patchText)) {
    throw new Error("Patch attempts to create a symlink — refused");
  }
  const patchFile = path.join(workspace, ".agentzero.patch");
  await fs.writeFile(patchFile, patchText, "utf8");
  try {
    await execFileP("git", ["init", "-q"], { cwd: workspace, timeout: 10000 });
    await execFileP("git", ["apply", "--whitespace=nowarn", patchFile], { cwd: workspace, timeout: 10000 });
  } finally {
    await fs.rm(patchFile, { force: true });
  }
}

/**
 * Transpile TypeScript sources to ESM `.mjs` next to the originals using the
 * host's TypeScript compiler (erasable-syntax benchmarks only). This is a
 * trusted, file-only transformation — no benchmark code executes during it.
 */
export async function transpileTypeScript(workspace: string): Promise<void> {
  let ts: typeof import("typescript");
  try {
    ts = await import("typescript");
  } catch {
    return; // typescript is a devDependency of this app; in prod images it is present too
  }
  for (const rel of await listFiles(path.join(workspace, "src")).catch(() => [] as string[])) {
    if (!rel.endsWith(".ts")) continue;
    const full = path.join(workspace, "src", rel);
    const source = await fs.readFile(full, "utf8");
    const out = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      fileName: rel,
    }).outputText;
    await fs.writeFile(full.replace(/\.ts$/, ".mjs"), out, "utf8");
  }
}

// ---------------------------------------------------------------------------
// Test execution (node --test, TAP reporter, parsed into TestResults)
// ---------------------------------------------------------------------------

export interface RawTestResult {
  name: string;
  suite: string;
  kind: "VISIBLE" | "HIDDEN" | "REGRESSION";
  status: "PASS" | "FAIL" | "ERROR" | "SKIPPED";
  durationMs: number | null;
  output: string;
}

export async function runTestFile(
  workspace: string,
  absTestPath: string,
  suite: string,
  kind: RawTestResult["kind"],
  runner: RunnerMode,
  limits?: { cpu?: number; memoryMb?: number },
  timeoutMs = 120_000
): Promise<RawTestResult[]> {
  const relInWorkspace = path.relative(workspace, absTestPath);
  const argv =
    runner === "docker"
      ? ["node", "--test", "--test-reporter=tap", `/workspace/${relInWorkspace}`]
      : ["node", "--test", "--test-reporter=tap", absTestPath];
  // For the docker path the generic runner already prepends the image.
  const result = await runCommand(argv, { cwd: workspace, timeoutMs, runner, limits });
  const tap = result.stdout + "\n" + result.stderr;
  const results: RawTestResult[] = [];
  const okRe = /^ok\s+\d+\s+-\s+(.+)$/;
  const notOkRe = /^not ok\s+\d+\s+-\s+(.+)$/;
  for (const line of tap.split(/\r?\n/)) {
    const ok = line.match(okRe);
    const notOk = line.match(notOkRe);
    const clean = (raw: string) => raw.trim().replace(new RegExp(`^${suite}:\\s*`), "");
    if (ok) results.push({ name: `${suite}: ${clean(ok[1])}`, suite, kind, status: "PASS", durationMs: null, output: "" });
    else if (notOk) results.push({ name: `${suite}: ${clean(notOk[1])}`, suite, kind, status: "FAIL", durationMs: null, output: cap(tap).slice(-4000) });
  }
  if (results.length === 0) {
    // The test file itself crashed (import error, syntax error) — one ERROR row.
    results.push({
      name: `${suite}: (suite failed to run)`,
      suite,
      kind,
      status: "ERROR",
      durationMs: result.durationMs,
      output: cap(tap).slice(-4000) || `exit code ${result.exitCode}`,
    });
  }
  return results;
}
