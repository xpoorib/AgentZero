# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately to the maintainers (open a security advisory on GitHub, or contact the repo owner) — **do not open a public issue first**. Include steps to reproduce and impact. We aim to acknowledge within 72 hours.

## Threat model (summary)

AgentZero executes untrusted code (agent patches and test suites). The design assumes benchmark code is hostile:

- **Sandboxing:** preferred mode runs each evaluation in a disposable Docker container (`--network none`, CPU/memory/pid caps, scrubbed environment, auto-remove). The fallback local runner uses per-participant temp workspaces with a scrubbed environment and hard timeouts — this is process isolation only and is labelled `local` in every report. `mock` mode executes nothing and produces null scores. The mode actually used is recorded per competition.
- **Credentials:** provider API keys and GitHub tokens are AES-256-GCM encrypted at rest (`AGENTZERO_ENCRYPTION_KEY`), decrypted only server-side inside adapters, never serialized to clients, never passed into sandboxes.
- **Auth:** scrypt password hashing; HMAC-signed httpOnly session cookies (7-day expiry); API keys stored as SHA-256 hashes and shown once; role checks (USER/ADMIN) plus per-resource ownership checks; auth endpoints rate-limited.
- **Input handling:** zod validation on all API inputs; agent file writes are path-traversal-guarded and confined to the participant workspace; hidden tests are never copied into agent workspaces nor exposed by the API; GitHub webhooks are HMAC-SHA256 verified when a secret is configured.
- **Audit:** logins, registrations, agent/credential changes, competition actions, and API-key events are written to the audit log.

## Audit notes (v0.1.1)

- **SSRF:** outbound fetches to user-configured agent endpoints pass through `src/lib/urlguard.ts` — metadata endpoints (169.254.169.254, 100.100.100.100, metadata.google.internal) are always blocked; private/loopback/link-local resolves are blocked unless `ALLOW_PRIVATE_AGENT_ENDPOINTS=true` (metadata stays blocked even then). Redirect hops are re-validated. Enforcement is **connection-time**, not just pre-flight: `guardedFetch` validates every DNS answer inside the undici connect lookup, so a hostname that resolves publicly during validation but rebinds to a private address at connect time is refused before any bytes are sent (mixed public+private answer sets and IPv4-mapped IPv6 are also rejected). Verified live in the final gates with a DNS-flipping probe: creation and runtime pre-flight saw a public address, the connect-time lookup flipped to loopback, the run failed as `AGENT_ERROR` with a null score, and a loopback listener recorded zero hits. **Limitation:** `guardedFetch` connects directly and intentionally ignores `HTTP(S)_PROXY` environment proxies; deployments that require an egress proxy must enforce egress policy at the network layer instead.
- **Public by design:** competitions and result reports are shareable via URL. Hidden-test *output* and raw patch text are redacted for non-owners; test names/scores remain public evidence.
- **CLI agents** (arbitrary shell) run **only** under the Docker runner; the local runner refuses them.
- **Local runner is a release blocker for public multi-tenant deployments**: agent-generated code executes with the app user's privileges during evaluation (scrubbed env, timeouts, CPU ulimit, but no container boundary). Public deployments MUST use `RUNNER_MODE=docker`.
- **Dependencies:** zod is on the patched 4.6.7 line. Remaining `npm audit` highs are build/generate-time only (postcss via Next.js — processes trusted build CSS, not runtime user input; prisma/effect/deepmerge via Prisma CLI) tracked via Dependabot; there is no known runtime-exploitable path in v0.1.1.

## Known limitations (v1)

- The in-memory rate limiter is per-instance; use a shared store (Redis) when scaling horizontally. Forwarded headers are trusted only when `TRUST_PROXY=true`.
- **Job recovery (implemented, single-instance):** every participant run persists an `ExecutionJob` row with a 20-minute lease refreshed by phase heartbeats (`src/lib/engine.ts`). A recovery sweep finalizes expired leases: the participant is marked `INFRA_ERROR` (never a fabricated score), the job is failed with the reason recorded, and a competition with no live participants left is finalized as `FAILED`. Covered by an integration test against a throwaway database. **What this is not:** there is no Redis, no distributed lock, and no separate worker service — the queue still runs in-process with a per-process concurrency cap of 2 competitions. Horizontal scaling is therefore **unsupported** until that architecture lands; run one app instance per database for the queue to behave as tested. (Database-level atomic claims still prevent double-starts if two instances ever share a DB, but caps and recovery sweeps are per-process.)
- **Docker mode is implemented but was NOT execution-verified in the final-gate environment** (no Docker daemon was available — Gate 1 recorded BLOCKED rather than falling back to local execution and pretending success). The exact container argv is built by a pure function (`buildDockerArgs` in `src/lib/runner.ts`) and unit-tested (operator-only image, `--network none`, `--cap-drop=ALL`, `no-new-privileges`, read-only rootfs, tmpfs bounds, clamped CPU/memory/pids, `--rm`). Unit tests prove the argv, **not** container-escape resistance or daemon behaviour. Operators must run `RUNNER_MODE=docker` end-to-end on their own host (sample + reference + no-op runs, resource-cap and cleanup checks) before trusting it with untrusted benchmarks. A packaged verifier exists for this: `npm run verify:docker` exercises the real runner against real containers (startup, CPU/memory/PID cgroup limits, network isolation, read-only rootfs, dropped caps, no-new-privileges, workspace isolation, env scrubbing, cleanup, timeout, cancellation) and writes a JSON report; exit 0 = PASS, 1 = FAIL, 3 = BLOCKED (no daemon). The daemon socket is deliberately not mounted in `docker-compose.yml` by default.
- Session tokens are stateless (7-day expiry); there is no per-session revocation list yet (password change/generation rotation is future work).
- CSRF: state-changing browser requests rely on SameSite=Lax session cookies plus JSON content-type requirements; API-key clients are CSRF-immune by design.

## Configuration status (final gates)

What is actually verified, as opposed to merely present in the code:

**Verified (automated tests + live probes in the gate environment)**
- SQLite/libsql default: clean install (`npm ci` → bootstrap → seed → build → start), schema↔bootstrap column parity for all 21 models (`scripts/check-schema-parity.mjs`), foreign-key enforcement, and end-to-end local-runner competitions with real scores (Reference 100, Baseline No-Op 69.23).
- Connection-time SSRF enforcement (live DNS-rebinding flip test; zero loopback listener hits; mixed-record and IPv4-mapped-IPv6 answers covered by unit tests).
- Job lease expiry/recovery and transactional result persistence (integration tests + live competition re-run with unchanged scores).
- Secret handling: repository payloads token-free, hidden outputs/patch text redacted for non-owners, CLI agents refused under the local runner, oversized bodies rejected.

**Implemented but NOT execution-verified**
- **Docker runner** — argv unit-tested; no daemon was available during Gate 1, so container startup, resource caps, network isolation, cleanup, timeout and cancellation behaviour against real containers remain unverified. Smoke-test on your host before production use.
- **PostgreSQL** — the schema is provider-portable by design (stringly-typed enums, `*Json` text) and the app selects the pg driver adapter by URL, but no PostgreSQL server was available in the gate environment, so migrations/transactions/concurrency on Postgres are unverified.

**Experimental / unsupported**
- Horizontal scaling: in-process queue, per-process concurrency cap and recovery sweep. Redis-backed durable queue, distributed locks and separate workers are designed-for (persisted `ExecutionJob` leases) but **not implemented**.
- The **local runner must never be used for public multi-tenancy** (see above) — it is a development/demo mode only.

## Private beta mode (`BETA_MODE`)

For a controlled private beta, set `BETA_MODE=true` (see `PRIVATE-BETA-CHECKLIST.md` for the full deployment procedure). In beta mode, on top of all controls above:

- **Registration closed** (email/password and first-time GitHub OAuth) unless `BETA_ALLOW_REGISTRATION=true`; existing users unaffected.
- **Competition creation** restricted to ADMINs and `BETA_ALLOWED_COMPETITION_CREATORS`; **benchmark submission** restricted to ADMINs and `BETA_ALLOWED_BENCHMARK_CREATORS`. Denials are audit-logged.
- **Trusted agents only:** execution requires each agent's kind in `BETA_TRUSTED_AGENT_KINDS` (default: demo/manual kinds — no outbound calls, no shell) or its id in `BETA_TRUSTED_AGENT_IDS`. Enforced at competition start (403 `AGENT_NOT_TRUSTED`), with an engine backstop.
- **Local runner disabled** for execution unless `BETA_ALLOW_LOCAL_RUNNER=true` (start route refuses with 403; engine refuses as defence-in-depth). Untrusted workloads require `RUNNER_MODE=docker` — and Docker must have passed `npm run verify:docker` on that host first.
- **Auditing:** beta denials, competition/benchmark/agent/key actions, and auth events land in the audit log. Execution limits are operator-configurable (`AGENTZERO_MAX_CONCURRENT_COMPETITIONS`, `AGENTZERO_JOB_LEASE_MS`, clamped).
- **Operations:** `GET /api/v1/health` (liveness + DB), `GET /api/v1/ready` (readiness + queue acceptance, aggregate counts only), `GET /api/v1/admin/status` (ADMIN-only: queue depth, failed jobs, expired leases, runner/beta posture). Structured JSON logs (`src/lib/log.ts`) redact secrets by key name.

Beta mode only ever restricts; with `BETA_MODE` unset/false, behaviour is unchanged.

## Supported versions

Only the latest `main` is security-supported during the pre-1.0 phase.
