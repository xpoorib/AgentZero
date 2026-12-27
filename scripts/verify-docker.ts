/**
 * AgentZero Docker sandbox verification (Gate 1 external package).
 *
 * Runs the EXISTING runner implementation (buildDockerArgs / runCommand from
 * src/lib/runner.ts) against REAL containers on a Docker host and checks the
 * security properties the sandbox claims: startup, CPU/memory/PID limits,
 * network isolation, read-only rootfs, dropped capabilities,
 * no-new-privileges, workspace isolation, env scrubbing, automatic cleanup,
 * timeout enforcement, and client-cancellation cleanup.
 *
 * Usage (on a host with Docker):
 *   npm run verify:docker
 *   npx tsx scripts/verify-docker.ts ./docker-verification-report.json
 *
 * Exit codes: 0 = all required checks PASS · 1 = at least one FAIL ·
 *             3 = BLOCKED (Docker daemon unavailable; nothing was verified).
 * A BLOCKED or FAIL verdict makes NO claim that Docker mode is safe.
 * The machine-readable report is written to the path given (default:
 * ./docker-verification-report.json).
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { buildDockerArgs, dockerAvailable, runCommand, sandboxImage } from "../src/lib/runner";

const execFileP = promisify(execFile);

type CheckStatus = "PASS" | "FAIL" | "BLOCKED";
interface CheckResult {
  name: string;
  required: boolean;
  status: CheckStatus;
  durationMs: number;
  details: string;
}

const results: CheckResult[] = [];
const leftovers: string[] = [];
let dockerServerVersion: string | null = null;

function record(name: string, status: CheckStatus, details: string, durationMs: number) {
  results.push({ name, required: true, status, durationMs, details: details.slice(0, 800) });
  console.log(`${status === "PASS" ? "✓" : status === "FAIL" ? "✗" : "⊘"} ${status}  ${name} — ${details.slice(0, 200)}`);
}

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  const t0 = Date.now();
  try {
    const details = await fn();
    record(name, "PASS", details, Date.now() - t0);
  } catch (e: any) {
    record(name, "FAIL", String(e?.message || e), Date.now() - t0);
  }
}

async function docker(args: string[], timeoutMs = 30_000): Promise<{ stdout: string; stderr: string }> {
  return execFileP("docker", args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 });
}

/** Ids of containers (running or stopped) whose mounts include this host workspace dir. */
async function containersMounting(workspace: string): Promise<string[]> {
  const { stdout } = await docker(["ps", "-aq"]);
  const ids = stdout.split(/\s+/).filter(Boolean);
  if (!ids.length) return [];
  const { stdout: insp } = await docker(["inspect", ...ids]);
  const parsed = JSON.parse(insp) as Array<{ Id: string; Mounts?: Array<{ Source?: string }> }>;
  return parsed.filter((c) => (c.Mounts || []).some((m) => m.Source === workspace)).map((c) => c.Id.slice(0, 12));
}

function expectOk(res: { exitCode: number | null; timedOut: boolean; stdout: string; stderr: string }, needle?: string) {
  if (res.timedOut) throw new Error(`command timed out (stdout=${res.stdout.slice(0, 120)} stderr=${res.stderr.slice(0, 200)})`);
  if (res.exitCode !== 0) throw new Error(`exit=${res.exitCode} stderr=${res.stderr.slice(0, 300)} stdout=${res.stdout.slice(0, 120)}`);
  if (needle && !res.stdout.includes(needle)) throw new Error(`expected "${needle}" in stdout, got: ${res.stdout.slice(0, 200)}`);
}

async function writeReport(reportPath: string, verdict: "PASS" | "FAIL" | "BLOCKED") {
  const report = {
    tool: "agentzero-docker-verification",
    version: 1,
    generatedAt: new Date().toISOString(),
    verdict,
    sandboxImage: sandboxImage(),
    dockerServerVersion,
    host: { platform: os.platform(), arch: os.arch(), release: os.release() },
    checks: results,
    leftoverContainers: leftovers,
    summary: {
      passed: results.filter((r) => r.status === "PASS").length,
      failed: results.filter((r) => r.status === "FAIL").length,
      blocked: results.filter((r) => r.status === "BLOCKED").length,
    },
  };
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`\nReport written: ${reportPath} (verdict=${verdict})`);
  return report;
}

async function main() {
  const reportPath = process.argv[2] && !process.argv[2].startsWith("--")
    ? path.resolve(process.argv[2])
    : path.join(process.cwd(), "docker-verification-report.json");
  const image = sandboxImage();
  console.log(`AgentZero Docker verification — image: ${image}\n`);

  // Preflight: without a daemon nothing can be verified. BLOCKED ≠ passed.
  if (!(await dockerAvailable())) {
    record("docker-availability", "BLOCKED", "Docker daemon not reachable (docker CLI missing or daemon down). Install Docker and start the daemon, then re-run.", 0);
    await writeReport(reportPath, "BLOCKED");
    console.log("VERDICT: BLOCKED — Docker execution NOT verified. Exit 3.");
    process.exit(3);
  }

  const wsA = await fs.mkdtemp(path.join(os.tmpdir(), "az-verify-a-"));
  const wsB = await fs.mkdtemp(path.join(os.tmpdir(), "az-verify-b-"));
  const runIn = (ws: string, argv: string[], timeoutMs = 20_000, limits?: { cpu: number; memoryMb: number }) =>
    runCommand(argv, { cwd: ws, timeoutMs, runner: "docker", limits });

  try {
    await check("docker-availability", async () => {
      const { stdout } = await docker(["version", "--format", "{{.Server.Version}}"]);
      dockerServerVersion = stdout.trim();
      return `Docker server ${dockerServerVersion} reachable`;
    });

    await check("sandbox-image", async () => {
      try {
        const { stdout } = await docker(["image", "inspect", "--format", "{{.Id}}", image]);
        return `image present (${stdout.trim().slice(0, 19)}…)`;
      } catch {
        await docker(["pull", image], 300_000);
        const { stdout } = await docker(["image", "inspect", "--format", "{{.Id}}", image]);
        return `pulled missing image (${stdout.trim().slice(0, 19)}…)`;
      }
    });

    await check("container-startup", async () => {
      const res = await runIn(wsA, ["node", "-e", "console.log('AZ_SANDBOX_OK')"]);
      expectOk(res, "AZ_SANDBOX_OK");
      return "container ran node and printed AZ_SANDBOX_OK";
    });

    await check("cpu-limit", async () => {
      const res = await runIn(wsA, ["sh", "-c", "cat /sys/fs/cgroup/cpu.max 2>/dev/null || cat /sys/fs/cgroup/cpu/cpu.cfs_quota_us /sys/fs/cgroup/cpu/cpu.cfs_period_us"], 20_000, { cpu: 0.5, memoryMb: 512 });
      expectOk(res);
      const out = res.stdout.trim();
      const [first, second] = out.split(/\s+/);
      if (first === "max") throw new Error(`CPU limit unlimited (cpu.max="max")`);
      const quota = Number(first);
      const period = Number(second || 100_000);
      const ratio = quota / period;
      if (!Number.isFinite(ratio) || Math.abs(ratio - 0.5) > 0.01) throw new Error(`expected 0.5 CPU, observed quota/period=${out} (ratio=${ratio})`);
      return `cgroup CPU quota/period=${out} (0.5 CPU)`;
    });

    await check("memory-limit", async () => {
      const res = await runIn(wsA, ["sh", "-c", "cat /sys/fs/cgroup/memory.max 2>/dev/null || cat /sys/fs/cgroup/memory/memory.limit_in_bytes"], 20_000, { cpu: 0.5, memoryMb: 512 });
      expectOk(res);
      const out = res.stdout.trim();
      const expected = String(512 * 1024 * 1024);
      if (out === "max" || out !== expected) throw new Error(`expected memory.max=${expected} (512MiB), observed "${out}"`);
      return "cgroup memory.max = 512MiB exactly";
    });

    await check("pid-limit", async () => {
      const res = await runIn(wsA, ["sh", "-c", "cat /sys/fs/cgroup/pids.max 2>/dev/null || cat /sys/fs/cgroup/pids/pids.max"]);
      expectOk(res);
      const out = res.stdout.trim();
      if (out !== "128") throw new Error(`expected pids.max=128, observed "${out}"`);
      return "cgroup pids.max = 128";
    });

    await check("network-isolation", async () => {
      const res = await runIn(wsA, ["node", "-e", "fetch('http://1.1.1.1/',{signal:AbortSignal.timeout(3000)}).then(()=>console.log('REACHED')).catch(()=>console.log('BLOCKED'))"]);
      expectOk(res, "BLOCKED");
      if (res.stdout.includes("REACHED")) throw new Error("container reached the public network despite --network none");
      return "outbound fetch to 1.1.1.1 blocked (no network namespace connectivity)";
    });

    await check("read-only-rootfs", async () => {
      const res = await runIn(wsA, ["sh", "-c", "touch /az-probe 2>/dev/null && echo WROTE_ROOT || echo ROOT_READONLY; touch /tmp/az-probe-ok && echo TMP_OK"]);
      expectOk(res, "ROOT_READONLY");
      if (!res.stdout.includes("TMP_OK")) throw new Error("expected tmpfs /tmp writable, got: " + res.stdout.slice(0, 200));
      return "rootfs read-only; bounded tmpfs /tmp writable";
    });

    await check("capabilities-dropped", async () => {
      const res = await runIn(wsA, ["sh", "-c", "grep CapEff /proc/self/status"]);
      expectOk(res, "CapEff:");
      const eff = res.stdout.match(/CapEff:\s*([0-9a-fA-F]+)/)?.[1] || "";
      if (!/^0+$/.test(eff)) throw new Error(`effective capabilities not dropped: CapEff=${eff}`);
      return "CapEff=0 (all capabilities dropped)";
    });

    await check("no-new-privileges", async () => {
      const res = await runIn(wsA, ["sh", "-c", "grep NoNewPrivs /proc/self/status"]);
      expectOk(res, "NoNewPrivs:");
      if (!/NoNewPrivs:\s*1/.test(res.stdout)) throw new Error(`NoNewPrivs not set: ${res.stdout.trim()}`);
      return "NoNewPrivs=1";
    });

    await check("environment-scrubbed", async () => {
      process.env.AZ_VERIFY_SENTINEL = "az-verify-sentinel-must-not-leak";
      const res = await runIn(wsA, ["sh", "-c", "env"]);
      expectOk(res);
      if (res.stdout.includes("az-verify-sentinel-must-not-leak")) throw new Error("host sentinel env var leaked into container environment");
      if (process.env.AUTH_SECRET && res.stdout.includes(process.env.AUTH_SECRET)) throw new Error("AUTH_SECRET value leaked into container environment");
      return "host env vars (sentinel) absent inside container";
    });

    await check("workspace-isolation", async () => {
      const write = await runIn(wsA, ["node", "-e", "require('fs').writeFileSync('/workspace/probe.txt','hello-from-a')"]);
      expectOk(write);
      const hostContent = await fs.readFile(path.join(wsA, "probe.txt"), "utf8").catch(() => null);
      if (hostContent !== "hello-from-a") throw new Error(`workspace write not visible on host (content=${JSON.stringify(hostContent)})`);
      const other = await runIn(wsB, ["node", "-e", "console.log(require('fs').existsSync('/workspace/probe.txt') ? 'SEES_A' : 'ISOLATED')"]);
      expectOk(other, "ISOLATED");
      return "workspace bind-mount is per-run; second workspace cannot see first workspace's files";
    });

    await check("automatic-cleanup", async () => {
      const found = [...(await containersMounting(wsA)), ...(await containersMounting(wsB))];
      if (found.length) { leftovers.push(...found); throw new Error(`containers still exist after exit (--rm violated): ${found.join(", ")}`); }
      return "no containers remain after completion (--rm effective)";
    });

    await check("timeout-enforcement", async () => {
      const res = await runIn(wsA, ["sleep", "30"], 2_000);
      if (!res.timedOut) throw new Error(`sleep 30 was not timed out at 2s (exit=${res.exitCode})`);
      if (res.durationMs > 20_000) throw new Error(`timeout took ${res.durationMs}ms to fire (limit 2000ms)`);
      await new Promise((r) => setTimeout(r, 1500));
      const found = await containersMounting(wsA);
      if (found.length) { leftovers.push(...found); throw new Error(`container(s) survived the runner timeout kill (orphaned): ${found.join(", ")} — runner must kill by container`); }
      return `sleep killed at ${res.durationMs}ms; no orphaned container`;
    });

    await check("cancellation", async () => {
      const child = spawn("docker", buildDockerArgs(["sleep", "60"], wsB), { stdio: ["ignore", "pipe", "pipe"] });
      const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
      let appeared = false;
      for (let i = 0; i < 20 && !appeared; i++) {
        await new Promise((r) => setTimeout(r, 250));
        appeared = (await containersMounting(wsB)).length > 0;
      }
      if (!appeared) { child.kill("SIGKILL"); throw new Error("container never started (docker run produced no container)"); }
      child.kill("SIGTERM");
      await Promise.race([closed, new Promise((r) => setTimeout(r, 5_000))]);
      await new Promise((r) => setTimeout(r, 1500));
      const found = await containersMounting(wsB);
      if (found.length) { leftovers.push(...found); throw new Error(`container(s) survived docker-client SIGTERM: ${found.join(", ")}`); }
      return "SIGTERM to docker client leaves no running container";
    });
  } finally {
    await fs.rm(wsA, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(wsB, { recursive: true, force: true }).catch(() => undefined);
  }

  const failed = results.filter((r) => r.status === "FAIL");
  const verdict = failed.length ? "FAIL" : "PASS";
  await writeReport(reportPath, verdict);
  console.log(`VERDICT: ${verdict} — ${results.filter((r) => r.status === "PASS").length} passed, ${failed.length} failed. Exit ${verdict === "PASS" ? 0 : 1}.`);
  if (leftovers.length) console.log(`Leftover containers (clean manually): docker rm -f ${leftovers.join(" ")}`);
  process.exit(verdict === "PASS" ? 0 : 1);
}

main().catch((e) => {
  console.error("verify-docker crashed:", e);
  process.exit(1);
});
