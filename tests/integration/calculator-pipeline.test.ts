import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  createWorkspace, destroyWorkspace, resolveTemplateDir, runTestFile, snapshotWorkspace,
  transpileTypeScript, changedFiles,
} from "@/lib/runner";
import { adapterForKind, collectAgentFiles } from "@/lib/agents";
import { computeScore } from "@/lib/scoring";

/**
 * REAL execution pipeline test (not mocked): copies the bundled calculator
 * benchmark into an isolated workspace, runs the actual test suites against
 * the buggy code (expecting genuine failures), applies the reference demo
 * agent's real file edit, then re-runs visible + hidden + regression suites
 * and scores the result with the production scoring engine.
 */
const templateDir = resolveTemplateDir("calculator");
const workspaces: string[] = [];

async function runAll(workspace: string) {
  await transpileTypeScript(workspace);
  const visible = await runTestFile(workspace, path.join(workspace, "tests/visible/visible.test.mjs"), "visible", "VISIBLE", "local");
  const regression = await runTestFile(workspace, path.join(workspace, "tests/regression/regression.test.mjs"), "regression", "REGRESSION", "local");
  return { visible, regression };
}

afterAll(async () => {
  for (const w of workspaces) await destroyWorkspace(w).catch(() => undefined);
});

describe("Fix Broken Calculator — real pipeline", () => {
  it("buggy code genuinely fails visible tests but passes regression tests", async () => {
    const ws = await createWorkspace(templateDir, "test-buggy");
    workspaces.push(ws);
    const { visible, regression } = await runAll(ws);
    const failed = visible.filter((r) => r.status === "FAIL" || r.status === "ERROR");
    const passed = visible.filter((r) => r.status === "PASS");
    // The benchmark is only meaningful if the starting code actually fails.
    expect(failed.length).toBeGreaterThanOrEqual(4);
    expect(passed.length).toBeGreaterThanOrEqual(3);
    expect(regression.every((r) => r.status === "PASS")).toBe(true);
    // Hidden tests must NOT be present in the agent workspace.
    await expect(fs.access(path.join(ws, "tests/hidden"))).rejects.toThrow();
  }, 120_000);

  it("reference demo agent's patch passes visible + hidden + regression and scores high", async () => {
    const ws = await createWorkspace(templateDir, "test-fixed");
    workspaces.push(ws);
    const before = await snapshotWorkspace(ws);
    const files = await collectAgentFiles(ws);
    const adapter = adapterForKind("REFERENCE_DEMO");
    const result = await adapter.run({
      workspace: ws,
      task: "fix the calculator",
      expectedBehavior: "",
      files,
      timeLimitSec: 300,
      runner: "local",
      agent: { id: "test", kind: "REFERENCE_DEMO", name: "Reference Solver (Demo)", model: null, baseUrl: null, command: null, patchText: null, configJson: "{}" },
      credential: null,
      benchmarkSlug: "fix-broken-calculator",
    });
    expect(result.outcome).toBe("COMPLETED");
    const after = await snapshotWorkspace(ws);
    expect(changedFiles(before, after)).toContain("src/calculator.ts");

    // Hidden tests enter only now — exactly like the production engine.
    await fs.mkdir(path.join(ws, "tests/hidden"), { recursive: true });
    await fs.copyFile(path.join(templateDir, "tests/hidden/hidden.test.mjs"), path.join(ws, "tests/hidden/hidden.test.mjs"));

    const { visible, regression } = await runAll(ws);
    const hidden = await runTestFile(ws, path.join(ws, "tests/hidden/hidden.test.mjs"), "hidden", "HIDDEN", "local");
    expect(visible.every((r) => r.status === "PASS")).toBe(true);
    expect(hidden.every((r) => r.status === "PASS")).toBe(true);
    expect(regression.every((r) => r.status === "PASS")).toBe(true);

    const score = computeScore({
      tests: [...visible, ...hidden, ...regression].map((r) => ({ name: r.name, kind: r.kind, status: r.status })),
      qualityChecks: [{ name: "tests_untouched", passed: true, detail: "ok" }],
      durationMs: result.durationMs,
      timeLimitSec: 300,
      timedOut: false,
      infraError: false,
    })!;
    expect(score.passed).toBe(true);
    expect(score.correctness).toBe(50);
    expect(score.regression).toBe(20);
  }, 120_000);

  it("agent file writes cannot escape the workspace (path traversal guard)", async () => {
    const ws = await createWorkspace(templateDir, "test-traversal");
    workspaces.push(ws);
    const adapter = adapterForKind("REFERENCE_DEMO");
    // Simulate a hostile/buggy LLM adapter response via direct writes:
    const { writeWorkspaceFile } = await import("@/lib/runner");
    await expect(writeWorkspaceFile(ws, "../escape.txt", "pwned")).rejects.toThrow(/outside its workspace/);
    await expect(fs.access(path.join(path.dirname(ws), "escape.txt"))).rejects.toThrow();
    void adapter;
  }, 60_000);
});

describe("symlink attacks (Gate 5)", () => {
  it("template copy excludes symlinked entries", async () => {
    const os = await import("node:os");
    const tpl = await fs.mkdtemp(path.join(os.tmpdir(), "az-tpl-"));
    await fs.mkdir(path.join(tpl, "src"), { recursive: true });
    await fs.writeFile(path.join(tpl, "src/real.ts"), "export const x = 1;\n");
    await fs.symlink("/etc/passwd", path.join(tpl, "src/link.txt"));
    const ws = await createWorkspace(tpl, "test-symlink-tpl");
    workspaces.push(ws);
    const names = await fs.readdir(path.join(ws, "src"));
    expect(names).toContain("real.ts");
    expect(names).not.toContain("link.txt");
    await fs.rm(tpl, { recursive: true, force: true });
  }, 60_000);

  it("writes through a symlinked directory cannot escape the workspace", async () => {
    const os = await import("node:os");
    const ws = await createWorkspace(templateDir, "test-symlink-write");
    workspaces.push(ws);
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "az-outside-"));
    try {
      await fs.symlink(outside, path.join(ws, "src/escape"), "dir");
      const { writeWorkspaceFile } = await import("@/lib/runner");
      await expect(writeWorkspaceFile(ws, "src/escape/pwned.txt", "pwned")).rejects.toThrow(/outside its workspace/);
      await expect(fs.access(path.join(outside, "pwned.txt"))).rejects.toThrow();
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  }, 60_000);
});
