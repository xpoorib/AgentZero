# Changelog

All notable changes to AgentZero are documented here. This project follows [Keep a Changelog](https://keepachangelog.com/) and uses semantic versioning (pre-1.0: minor may break).

## [Unreleased]

Final-gate hardening on top of v0.1.1 (not yet tagged/released).

### Security
- **Connection-time SSRF enforcement**: `guardedFetch` (`src/lib/urlguard.ts`) validates every DNS answer inside the undici connect lookup, closing the DNS-rebinding TOCTOU window that pre-flight validation alone leaves open. Mixed public+private answer sets, IPv4-mapped IPv6, and metadata addresses are rejected at connect time; redirect hops re-enter the guarded path. Live-verified with a DNS-flipping probe against a loopback listener (zero hits, null score, `AGENT_ERROR`). Direct connections only — env proxies are intentionally not honoured; use network-level egress policy where a proxy is required.
- **Docker argv**: container arguments are built by the pure, unit-tested `buildDockerArgs` in `src/lib/runner.ts` (operator-only image, `--cap-drop=ALL`, `no-new-privileges`, read-only rootfs, clamped limits). ⚠️ Actual container execution remains **unverified** — no Docker daemon was available in the gate environment (see Known limitations).

### Reliability
- **Job leases + recovery**: `ExecutionJob` rows carry a 20-minute lease refreshed by phase heartbeats. Expired leases are recovered by a sweep: participant → `INFRA_ERROR` (no fabricated score), job failed with reason, competition finalized when nothing live remains. Idempotent; covered by an integration test against a throwaway DB.
- **Concurrency cap**: at most 2 competitions run in-process at once (`MAX_CONCURRENT_COMPETITIONS` in `src/lib/engine.ts`).
- **Transactional persistence**: per-participant test results and the evaluation+participant-status update are written in single transactions (no partial results on failure). Live re-run confirmed unchanged scores (Reference 100 / No-Op 69.23).
- **Schema parity check**: `scripts/check-schema-parity.mjs` asserts every Prisma scalar field exists as a column in the bootstrapped SQLite DB (and vice versa) — 21 models match. SQLite FK enforcement probe-verified.

### Tests
- 46 total (was 28): connection-time DNS guard cases (private/mixed/mapped-IPv6/metadata), `buildDockerArgs` argv cases, template/write symlink attacks, abandoned-job recovery. Clean-install rerun (fresh copy: `npm ci` → bootstrap → parity → typecheck → lint → tests → build → start) passes.

### Known limitations (honest)
- **Docker execution is BLOCKED/unverified in the gate environment** — no daemon, socket, or Compose available; no silent local fallback was used to claim success. Operators must smoke-test `RUNNER_MODE=docker` on their own host.
- PostgreSQL path is implemented (provider switch + pg adapter) but was not executed against a live server in the gates.
- Distributed execution (Redis queue, distributed locks, separate workers) is **not implemented**; the verified topology is a single app instance owning the in-process queue.
- SSE remains unauthenticated by design for public competitions, mitigated by existence checks, a 10-minute stream cap, and non-owner redaction.

## [0.1.1] — Security hardening (audit fixes)

### Security
- **SSRF guard** on all outbound agent-endpoint fetches: private/loopback/metadata targets blocked (including redirect hops); `ALLOW_PRIVATE_AGENT_ENDPOINTS=true` opt-in for local LLM servers. Verified by live probe.
- **Secret-redaction**: repository connections no longer serialize token fields; hidden-test failure output and raw patch text are stripped for non-owner public viewers.
- **Docker runner**: sandbox image is operator-controlled only (`AGENTZERO_SANDBOX_IMAGE`, default `node:22-alpine`) — benchmark records can no longer select arbitrary images; added `--cap-drop=ALL`, `--security-opt=no-new-privileges`, read-only rootfs, clamped CPU/memory limits.
- **CLI agents require the Docker runner** — arbitrary shell commands are refused in local mode.
- **Race-safe lifecycle**: atomic DRAFT→QUEUED and QUEUED→PREPARING claims; cancellation honoured between participants; per-participant `ExecutionJob` rows now persisted.
- **GitHub OAuth**: anti-CSRF `state` parameter; owner/repo path segments validated + URL-encoded.
- **Auth**: login timing equalisation (dummy scrypt), per-email rate limits, `X-Forwarded-For` trusted only with `TRUST_PROXY=true`.
- **Workspace safety**: symlink entries excluded from template copies; symlink-aware write guard; symlink-creating patches refused; CPU-time `ulimit` best-effort for local test processes; loud startup warning in local mode.
- **Request guard middleware**: 2 MiB body cap on `/api/*` + baseline security headers.
- **zod upgraded 3.x → 4.6.7** (fixes GHSA-mrhx-c7xc-m3w5).

### Added
- `postinstall: prisma generate` so fresh installs work without a manual step.
- Tests: 28 total (SSRF guard, redaction, scoring edge cases).


### Added
- Full platform v0.1.0: landing, leaderboard (shrinkage-adjusted + Wilson CIs), benchmark catalog/detail, agents directory/detail, docs, about.
- Auth: email/password (scrypt), HMAC session cookies, optional GitHub OAuth, API keys (hashed, shown once), ADMIN/USER roles, audit log, rate-limited auth endpoints.
- Dashboard: overview, repositories (manual connect + GitHub OAuth repo/branch browsing), agents (encrypted credentials, rotation), competitions list + creation wizard, settings/API keys.
- Competition engine: DRAFT→QUEUED→PREPARING→RUNNING→EVALUATING→COMPLETED/FAILED/CANCELLED state machine, per-participant isolated workspaces, persisted events with SSE (`?stream=1`) + polling fallback, patch/test artifacts.
- Agent adapters: OpenAI-compatible, Anthropic, Gemini, custom HTTP, CLI (in-sandbox), manual patch (git apply), REFERENCE_DEMO + NOOP_DEMO demonstration agents (always labelled, real execution).
- Runner backends: Docker (`--network none`, CPU/memory caps) and local isolated workspaces; `mock` mode yields null scores. Actual mode recorded per competition.
- Evaluation: visible + hidden (never exposed to agents) + regression suites via `node --test` (TAP), TypeScript transpilation, static quality checks, timeouts recorded separately from test failures.
- Scoring v1 (50/20/15/10/5) with persisted breakdowns; infra failures produce no score.
- Reports: JSON and Markdown export per participant with reproduction instructions.
- Sample benchmark "Fix Broken Calculator" (TypeScript, 4 documented bugs, hidden/regression suites).
- Tooling: Vitest suite (17 tests incl. real-execution pipeline), ESLint flat config, TypeScript strict, GitHub Actions CI, Dependabot, Dockerfile + docker-compose (Postgres), offline DB bootstrap script.

### Known limitations
- SQLite/libsql is the committed default DB (zero-infra); PostgreSQL via one-line Prisma provider switch + `prisma migrate dev`.
- In-process job queue; per-instance in-memory rate limiting.
- GitHub PR creation after evaluation not yet implemented (planned, never automatic).
