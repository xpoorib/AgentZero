/**
 * Private-beta deployment policy (BETA_MODE).
 *
 * When BETA_MODE=true the deployment switches to a restricted, operator-
 * controlled posture suitable for a controlled private beta:
 * - Registration is closed unless BETA_ALLOW_REGISTRATION=true.
 * - Competition creation is limited to ADMINs and emails listed in
 *   BETA_ALLOWED_COMPETITION_CREATORS.
 * - Benchmark submission is limited to ADMINs and emails listed in
 *   BETA_ALLOWED_BENCHMARK_CREATORS.
 * - Only trusted agent configurations may execute: agents whose id is in
 *   BETA_TRUSTED_AGENT_IDS or whose kind is in BETA_TRUSTED_AGENT_KINDS
 *   (default: REFERENCE_DEMO, NOOP_DEMO, MANUAL_PATCH — no outbound calls,
 *   no shell). Endpoint/CLI agents must be explicitly allowlisted by the
 *   operator; CLI agents additionally still require the Docker runner.
 * - The local runner is disabled (it executes untrusted code with the app
 *   user's privileges) unless BETA_ALLOW_LOCAL_RUNNER=true explicitly
 *   acknowledges trusted-only workloads.
 *
 * With BETA_MODE unset/false every predicate is permissive and behaviour is
 * exactly the pre-beta behaviour — beta mode only ever *restricts*.
 * All functions are pure and take an injectable env for unit testing.
 */

export type EnvLike = Record<string, string | undefined>;

const envOf = (env?: EnvLike): EnvLike => env ?? process.env;

function isTrue(v: string | undefined): boolean {
  return v === "true";
}

export function isBetaMode(env?: EnvLike): boolean {
  return isTrue(envOf(env).BETA_MODE);
}

/** Registration (email/password and first-time GitHub OAuth) open? */
export function registrationOpen(env?: EnvLike): boolean {
  const e = envOf(env);
  return !isBetaMode(e) || isTrue(e.BETA_ALLOW_REGISTRATION);
}

function allowList(env: EnvLike, key: string): string[] {
  return (env[key] || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export interface BetaActor {
  role: string;
  email: string;
}

export function canCreateCompetitions(user: BetaActor, env?: EnvLike): boolean {
  const e = envOf(env);
  if (!isBetaMode(e)) return true;
  if (user.role === "ADMIN") return true;
  return allowList(e, "BETA_ALLOWED_COMPETITION_CREATORS").includes(user.email.toLowerCase());
}

export function canSubmitBenchmarks(user: BetaActor, env?: EnvLike): boolean {
  const e = envOf(env);
  if (!isBetaMode(e)) return true;
  if (user.role === "ADMIN") return true;
  return allowList(e, "BETA_ALLOWED_BENCHMARK_CREATORS").includes(user.email.toLowerCase());
}

export const DEFAULT_TRUSTED_AGENT_KINDS = ["REFERENCE_DEMO", "NOOP_DEMO", "MANUAL_PATCH"];

export function trustedAgentKinds(env?: EnvLike): string[] {
  const e = envOf(env);
  const raw = e.BETA_TRUSTED_AGENT_KINDS;
  if (raw === undefined) return [...DEFAULT_TRUSTED_AGENT_KINDS];
  return raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function isTrustedAgent(agent: { id: string; kind: string }, env?: EnvLike): boolean {
  const e = envOf(env);
  if (!isBetaMode(e)) return true;
  if (allowList(e, "BETA_TRUSTED_AGENT_IDS").includes(agent.id.toLowerCase())) return true;
  return trustedAgentKinds(e).includes(agent.kind.toUpperCase());
}

export function untrustedAgents<T extends { id: string; kind: string }>(agents: T[], env?: EnvLike): T[] {
  return agents.filter((a) => !isTrustedAgent(a, env));
}

/** Local runner permitted under beta policy? (Default: no.) */
export function betaAllowsLocalRunner(env?: EnvLike): boolean {
  const e = envOf(env);
  return !isBetaMode(e) || isTrue(e.BETA_ALLOW_LOCAL_RUNNER);
}

/** Human-readable summary for admin status endpoints (no emails/secrets). */
export function betaSummary(env?: EnvLike) {
  const e = envOf(env);
  return {
    betaMode: isBetaMode(e),
    registrationOpen: registrationOpen(e),
    localRunnerAllowed: betaAllowsLocalRunner(e),
    trustedAgentKinds: trustedAgentKinds(e),
  };
}
