import { describe, expect, it } from "vitest";
import {
  betaAllowsLocalRunner,
  canCreateCompetitions,
  canSubmitBenchmarks,
  isBetaMode,
  isTrustedAgent,
  registrationOpen,
  trustedAgentKinds,
  untrustedAgents,
} from "@/lib/beta";
import { jobLeaseMs, maxConcurrentCompetitions } from "@/lib/engine";

const BETA = { BETA_MODE: "true" };
const user = { role: "USER", email: "person@example.com" };
const admin = { role: "ADMIN", email: "root@example.com" };

describe("beta mode predicates", () => {
  it("isBetaMode only for exact 'true'", () => {
    expect(isBetaMode({})).toBe(false);
    expect(isBetaMode({ BETA_MODE: "true" })).toBe(true);
    expect(isBetaMode({ BETA_MODE: "1" })).toBe(false);
    expect(isBetaMode({ BETA_MODE: "TRUE" })).toBe(false);
  });

  it("registration is open outside beta, closed in beta unless opted in", () => {
    expect(registrationOpen({})).toBe(true);
    expect(registrationOpen(BETA)).toBe(false);
    expect(registrationOpen({ ...BETA, BETA_ALLOW_REGISTRATION: "true" })).toBe(true);
  });

  it("competition creation: admins or allowlisted emails only in beta", () => {
    expect(canCreateCompetitions(user, {})).toBe(true);
    expect(canCreateCompetitions(user, BETA)).toBe(false);
    expect(canCreateCompetitions(admin, BETA)).toBe(true);
    expect(canCreateCompetitions(user, { ...BETA, BETA_ALLOWED_COMPETITION_CREATORS: "Person@Example.com, other@x.dev" })).toBe(true);
    expect(canCreateCompetitions({ role: "USER", email: "nope@example.com" }, { ...BETA, BETA_ALLOWED_COMPETITION_CREATORS: "person@example.com" })).toBe(false);
  });

  it("benchmark submission has its own allowlist", () => {
    expect(canSubmitBenchmarks(user, BETA)).toBe(false);
    expect(canSubmitBenchmarks(admin, BETA)).toBe(true);
    expect(canSubmitBenchmarks(user, { ...BETA, BETA_ALLOWED_BENCHMARK_CREATORS: "person@example.com" })).toBe(true);
    // Competition allowlist does not grant benchmark submission.
    expect(canSubmitBenchmarks(user, { ...BETA, BETA_ALLOWED_COMPETITION_CREATORS: "person@example.com" })).toBe(false);
  });
});

describe("trusted agent configurations", () => {
  it("defaults to demo/manual kinds only", () => {
    expect(trustedAgentKinds(BETA)).toEqual(["REFERENCE_DEMO", "NOOP_DEMO", "MANUAL_PATCH"]);
    expect(isTrustedAgent({ id: "a1", kind: "REFERENCE_DEMO" }, BETA)).toBe(true);
    expect(isTrustedAgent({ id: "a2", kind: "OPENAI_COMPATIBLE" }, BETA)).toBe(false);
    expect(isTrustedAgent({ id: "a3", kind: "CLI" }, BETA)).toBe(false);
  });

  it("outside beta everything is trusted (no behaviour change)", () => {
    expect(isTrustedAgent({ id: "a2", kind: "OPENAI_COMPATIBLE" }, {})).toBe(true);
  });

  it("operator can trust kinds or specific agent ids", () => {
    const env = { ...BETA, BETA_TRUSTED_AGENT_KINDS: "openai_compatible, manual_patch", BETA_TRUSTED_AGENT_IDS: "special-1" };
    expect(trustedAgentKinds(env)).toEqual(["OPENAI_COMPATIBLE", "MANUAL_PATCH"]);
    expect(isTrustedAgent({ id: "a2", kind: "OPENAI_COMPATIBLE" }, env)).toBe(true);
    expect(isTrustedAgent({ id: "special-1", kind: "CLI" }, env)).toBe(true);
    expect(isTrustedAgent({ id: "a9", kind: "CLI" }, env)).toBe(false);
  });

  it("untrustedAgents filters for the start gate", () => {
    const agents = [
      { id: "1", kind: "NOOP_DEMO" },
      { id: "2", kind: "ANTHROPIC" },
    ];
    expect(untrustedAgents(agents, BETA).map((a) => a.id)).toEqual(["2"]);
    expect(untrustedAgents(agents, {})).toEqual([]);
  });
});

describe("local runner policy", () => {
  it("allowed outside beta; disabled in beta unless explicitly opted in", () => {
    expect(betaAllowsLocalRunner({})).toBe(true);
    expect(betaAllowsLocalRunner(BETA)).toBe(false);
    expect(betaAllowsLocalRunner({ ...BETA, BETA_ALLOW_LOCAL_RUNNER: "true" })).toBe(true);
  });
});

describe("configurable execution limits (clamped)", () => {
  it("maxConcurrentCompetitions defaults to 2 and clamps 1..16", () => {
    expect(maxConcurrentCompetitions({})).toBe(2);
    expect(maxConcurrentCompetitions({ AGENTZERO_MAX_CONCURRENT_COMPETITIONS: "4" })).toBe(4);
    expect(maxConcurrentCompetitions({ AGENTZERO_MAX_CONCURRENT_COMPETITIONS: "0" })).toBe(2);
    expect(maxConcurrentCompetitions({ AGENTZERO_MAX_CONCURRENT_COMPETITIONS: "99" })).toBe(16);
    expect(maxConcurrentCompetitions({ AGENTZERO_MAX_CONCURRENT_COMPETITIONS: "abc" })).toBe(2);
  });

  it("jobLeaseMs defaults to 20m and clamps 60s..2h", () => {
    expect(jobLeaseMs({})).toBe(20 * 60_000);
    expect(jobLeaseMs({ AGENTZERO_JOB_LEASE_MS: "60000" })).toBe(60_000);
    expect(jobLeaseMs({ AGENTZERO_JOB_LEASE_MS: "1000" })).toBe(60_000);
    expect(jobLeaseMs({ AGENTZERO_JOB_LEASE_MS: "999999999" })).toBe(2 * 60 * 60_000);
    expect(jobLeaseMs({ AGENTZERO_JOB_LEASE_MS: "abc" })).toBe(20 * 60_000);
  });
});
