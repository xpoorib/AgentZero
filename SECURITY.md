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

- **SSRF:** outbound fetches to user-configured agent endpoints pass through `src/lib/urlguard.ts` — metadata endpoints (169.254.169.254, 100.100.100.100, metadata.google.internal) are always blocked; private/loopback resolves are blocked unless `ALLOW_PRIVATE_AGENT_ENDPOINTS=true`. Redirect hops are re-validated. Residual DNS-rebinding TOCTOU is documented in the guard.
- **Public by design:** competitions and result reports are shareable via URL. Hidden-test *output* and raw patch text are redacted for non-owners; test names/scores remain public evidence.
- **CLI agents** (arbitrary shell) run **only** under the Docker runner; the local runner refuses them.
- **Local runner is a release blocker for public multi-tenant deployments**: agent-generated code executes with the app user's privileges during evaluation (scrubbed env, timeouts, CPU ulimit, but no container boundary). Public deployments MUST use `RUNNER_MODE=docker`.
- **Dependencies:** zod is on the patched 4.6.7 line. Remaining `npm audit` highs are build/generate-time only (postcss via Next.js — processes trusted build CSS, not runtime user input; prisma/effect/deepmerge via Prisma CLI) tracked via Dependabot; there is no known runtime-exploitable path in v0.1.1.

## Known limitations (v1)

- The in-memory rate limiter is per-instance; use a shared store (Redis) when scaling horizontally. Forwarded headers are trusted only when `TRUST_PROXY=true`.
- A server restart mid-competition leaves the competition in a non-terminal state (no automatic requeue in v0.1.x); owners can cancel and re-run.
- The job queue runs in-process (ExecutionJob rows are persisted for audit/recovery tooling).
- Docker mode requires the app host to reach a Docker daemon; the socket is deliberately not mounted in `docker-compose.yml` by default.
- Session tokens are stateless (7-day expiry); there is no per-session revocation list yet (password change/generation rotation is future work).
- CSRF: state-changing browser requests rely on SameSite=Lax session cookies plus JSON content-type requirements; API-key clients are CSRF-immune by design.

## Supported versions

Only the latest `main` is security-supported during the pre-1.0 phase.
