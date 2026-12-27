import { describe, expect, it } from "vitest";
import { adjustedMean, computeScore, wilsonInterval, type TestOutcome } from "@/lib/scoring";

const t = (name: string, kind: TestOutcome["kind"], status: TestOutcome["status"]): TestOutcome => ({ name, kind, status });
const qualityPass = [
  { name: "tests_untouched", passed: true, detail: "ok" },
  { name: "changes_confined_to_src", passed: true, detail: "ok" },
  { name: "no_debug_leftovers", passed: true, detail: "ok" },
  { name: "no_forbidden_patterns", passed: true, detail: "ok" },
  { name: "change_size_sane", passed: true, detail: "ok" },
];

describe("computeScore (scoring-v1)", () => {
  it("awards 100 for a perfect, fast run", () => {
    const s = computeScore({
      tests: [t("a", "VISIBLE", "PASS"), t("b", "HIDDEN", "PASS"), t("c", "REGRESSION", "PASS")],
      qualityChecks: qualityPass,
      durationMs: 1_000,
      timeLimitSec: 300,
      timedOut: false,
      infraError: false,
    })!;
    expect(s.passed).toBe(true);
    expect(s.correctness).toBe(50);
    expect(s.regression).toBe(20);
    expect(s.quality).toBe(15);
    expect(s.reliability).toBe(5);
    expect(s.efficiency).toBeGreaterThan(9);
    expect(s.total).toBeGreaterThan(99);
    expect(s.total).toBeLessThanOrEqual(100);
  });

  it("scores partial correctness proportionally and never inflates", () => {
    const s = computeScore({
      tests: [t("a", "VISIBLE", "PASS"), t("b", "VISIBLE", "FAIL"), t("c", "HIDDEN", "PASS"), t("d", "HIDDEN", "ERROR"), t("r", "REGRESSION", "FAIL")],
      qualityChecks: qualityPass.map((q, i) => (i === 0 ? { ...q, passed: false } : q)),
      durationMs: 150_000,
      timeLimitSec: 300,
      timedOut: false,
      infraError: false,
    })!;
    expect(s.correctness).toBe(25); // 2/4
    expect(s.regression).toBe(0);
    expect(s.quality).toBe(12); // 4/5 * 15
    expect(s.passed).toBe(false);
  });

  it("returns null for infrastructure failures (no fabricated zero)", () => {
    expect(computeScore({ tests: [], qualityChecks: [], durationMs: null, timeLimitSec: 300, timedOut: false, infraError: true })).toBeNull();
  });

  it("timeout zeroes reliability but still scores evaluated tests", () => {
    const s = computeScore({
      tests: [t("a", "VISIBLE", "PASS")],
      qualityChecks: qualityPass,
      durationMs: 300_000,
      timeLimitSec: 300,
      timedOut: true,
      infraError: false,
    })!;
    expect(s.reliability).toBe(0);
    expect(s.notes.join(" ")).toMatch(/timed out/i);
  });

  it("missing duration excludes efficiency as null instead of 0", () => {
    const s = computeScore({
      tests: [t("a", "VISIBLE", "PASS")],
      qualityChecks: qualityPass,
      durationMs: null,
      timeLimitSec: 300,
      timedOut: false,
      infraError: false,
    })!;
    expect(s.efficiency).toBeNull();
    expect(s.total).toBe(50 + 20 + 15 + 5); // no efficiency points invented or deducted
  });
});

describe("leaderboard statistics", () => {
  it("wilson interval widens for small samples", () => {
    const small = wilsonInterval(1, 1);
    const large = wilsonInterval(100, 100);
    expect(small.low).toBeLessThan(large.low);
    expect(small.high).toBeLessThanOrEqual(1);
  });
  it("shrinkage pulls single-run agents toward the global mean", () => {
    const oneRun = adjustedMean([100], 50);
    const proven = adjustedMean(Array(20).fill(100), 50);
    expect(proven).toBeGreaterThan(oneRun);
    expect(oneRun).toBeLessThan(100);
  });
});
