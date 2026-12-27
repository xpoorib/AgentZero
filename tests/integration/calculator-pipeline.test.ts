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
