# Changelog

All notable changes to AgentZero are documented here. This project follows [Keep a Changelog](https://keepachangelog.com/) and uses semantic versioning (pre-1.0: minor may break).

## [Unreleased]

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
