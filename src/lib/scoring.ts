/**
 * AgentZero scoring — version "scoring-v1" (documented in /docs and README).
 *
 *  Functional correctness  50 pts — fraction of visible+hidden functional tests passing.
 *  Regression safety       20 pts — fraction of regression tests (green on the
 *                                   original code) still passing after the patch.
 *  Code quality            15 pts — transparent static checks (see below).
 *  Resource efficiency     10 pts — agent wall-clock vs. the benchmark time limit.
 *  Execution reliability    5 pts — completed within limits without infra failure.
 *
 * Rules (spec §10): a timeout is recorded separately from a test failure;
 * infrastructure failures produce NO score (null) rather than a fake zero;
 * missing measurements are null, never silently 0; every score ships with a
 * full breakdown that is persisted and shown in reports.
 */

export interface TestOutcome {
  name: string;
  kind: "VISIBLE" | "HIDDEN" | "REGRESSION";
  status: "PASS" | "FAIL" | "ERROR" | "SKIPPED";
}

export interface QualityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface ScoreInput {
  tests: TestOutcome[];
  qualityChecks: QualityCheck[];
  durationMs: number | null;
  timeLimitSec: number;
  timedOut: boolean;
  infraError: boolean;
}

export interface ScoreBreakdown {
  scoringVersion: string;
  correctness: number;
  regression: number;
  quality: number;
  efficiency: number | null;
  reliability: number;
  total: number;
  passed: boolean;
  functional: { passed: number; total: number; details: TestOutcome[] };
  regressionDetail: { passed: number; total: number };
  qualityChecks: QualityCheck[];
  notes: string[];
}

export const SCORING_VERSION = "scoring-v1";
export const SCORE_WEIGHTS = { correctness: 50, regression: 20, quality: 15, efficiency: 10, reliability: 5 } as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeScore(input: ScoreInput): ScoreBreakdown | null {
  if (input.infraError) return null; // never fabricate a score for infra failures

  const functional = input.tests.filter((t) => t.kind === "VISIBLE" || t.kind === "HIDDEN");
  const regression = input.tests.filter((t) => t.kind === "REGRESSION");
  const fPass = functional.filter((t) => t.status === "PASS").length;
  const rPass = regression.filter((t) => t.status === "PASS").length;

  const correctness = functional.length ? (fPass / functional.length) * SCORE_WEIGHTS.correctness : 0;
  const regressionScore = regression.length ? (rPass / regression.length) * SCORE_WEIGHTS.regression : SCORE_WEIGHTS.regression;

  const qPass = input.qualityChecks.filter((c) => c.passed).length;
  const quality = input.qualityChecks.length ? (qPass / input.qualityChecks.length) * SCORE_WEIGHTS.quality : 0;

  let efficiency: number | null = null;
  if (input.durationMs !== null && input.timeLimitSec > 0) {
    const ratio = Math.min(1, input.durationMs / (input.timeLimitSec * 1000));
    efficiency = round2((1 - ratio) * SCORE_WEIGHTS.efficiency);
  }

  const reliability = input.timedOut ? 0 : SCORE_WEIGHTS.reliability;

  const parts = [correctness, regressionScore, quality, reliability, ...(efficiency === null ? [] : [efficiency])];
  const total = round2(parts.reduce((a, b) => a + b, 0));

  const notes: string[] = [];
  if (input.timedOut) notes.push("Agent timed out; reliability scored 0 and the partial patch was evaluated separately from test failures.");
  if (efficiency === null) notes.push("No duration measurement available; efficiency component excluded (not scored as 0).");
  if (!regression.length) notes.push("Benchmark defines no regression suite; regression component awarded in full.");

  return {
    scoringVersion: SCORING_VERSION,
    correctness: round2(correctness),
    regression: round2(regressionScore),
    quality: round2(quality),
    efficiency,
    reliability,
    total,
    passed: functional.length > 0 && fPass === functional.length,
    functional: { passed: fPass, total: functional.length, details: functional },
    regressionDetail: { passed: rPass, total: regression.length },
    qualityChecks: input.qualityChecks,
    notes,
  };
}

/** Wilson score interval for a success rate — shown on the leaderboard so
 *  small samples are not presented as precise rankings. */
export function wilsonInterval(successes: number, total: number): { rate: number; low: number; high: number } {
  if (total === 0) return { rate: 0, low: 0, high: 1 };
  const z = 1.96;
  const p = successes / total;
  const denom = 1 + (z * z) / total;
  const centre = p + (z * z) / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total);
  return {
    rate: round2(p * 100) / 100,
    low: Math.max(0, round2(((centre - margin) / denom) * 100) / 100),
    high: Math.min(1, round2(((centre + margin) / denom) * 100) / 100),
  };
}

/** Shrinkage-adjusted mean: pulls small samples toward the global mean so an
 *  agent with a single lucky run cannot outrank a proven one. k = pseudo-count. */
export function adjustedMean(samples: number[], globalMean: number, k = 3): number {
  if (!samples.length) return globalMean;
  const sum = samples.reduce((a, b) => a + b, 0);
  return round2((sum + k * globalMean) / (samples.length + k));
}
