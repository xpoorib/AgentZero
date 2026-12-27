# AgentZero

**Prove what AI can actually build.**

One bug. Multiple AI agents. One objective winner — decided by executed tests, not by an agent grading itself.

AgentZero is an open-source platform for benchmarking AI coding agents on real software-engineering tasks. Submit a repository task, run competing agents against the identical starting commit in isolated workspaces, and compare verified results: test outcomes, regressions, changed files, time, tokens, and cost.

![License](https://img.shields.io/badge/license-MIT-blue.svg) ![Stack](https://img.shields.io/badge/stack-Next.js%2015%20·%20TypeScript%20·%20Prisma-blue)

## Features

- **Competitions** — create a draft, queue it, and watch it progress `DRAFT → QUEUED → PREPARING → RUNNING → EVALUATING → COMPLETED` with a persisted, real event timeline (SSE + polling).
- **Provider-independent agents** — OpenAI-compatible endpoints, Anthropic, Google Gemini, custom HTTP agents, CLI agents (run in-sandbox), manual patches, and clearly-labelled built-in demonstration agents. One adapter interface; credentials encrypted at rest (AES-256-GCM), never returned by the API.
- **Real evaluation** — visible tests, **hidden evaluation tests** (never copied into agent workspaces or exposed via API), and a regression suite. Timeouts are recorded separately from test failures; infrastructure failures produce **no score** rather than a fabricated zero.
- **Transparent scoring (v1)** — correctness 50 · regression safety 20 · code quality 15 · resource efficiency 10 · execution reliability 5. Every score ships with its full breakdown.
- **Leaderboard with statistical honesty** — shrinkage-adjusted means (small samples pulled toward the global mean) and Wilson confidence intervals; demonstration agents labelled everywhere.
- **GitHub integration** — OAuth sign-in, repository connection by URL with metadata verification, branch/commit browsing, optional webhook receiver (HMAC-verified). Pull-request creation is intentionally **not** automatic (see roadmap).
- **Reports** — every result exports as JSON or Markdown with patch summary, per-test outcomes, timing/tokens/cost (when measurable), and reproduction instructions.
- **Accounts & API keys** — email/password (scrypt) + optional GitHub OAuth, role-based access (USER/ADMIN), owner-scoped authorization, SHA-256-hashed API keys, audit logging, rate-limited auth endpoints.

## Architecture

```
Next.js 15 (App Router, TypeScript strict)
├── src/app                 Pages (SSR public + client dashboard/arena) and route handlers
├── src/app/api/v1          Versioned REST API (auth, benchmarks, agents, repositories,
│                           competitions, events/SSE, leaderboard, results/export, api-keys)
├── src/lib/engine.ts       Competition lifecycle, evaluation pipeline, leaderboard math
├── src/lib/runner.ts       Sandbox backends: Docker (--network none, CPU/mem caps)
│                           or local isolated workspaces (labelled honestly); mock mode
├── src/lib/agents.ts       Agent adapters: OpenAI-compatible, Anthropic, Gemini,
│                           custom HTTP, CLI, manual patch, demo agents
├── src/lib/scoring.ts      scoring-v1 + Wilson intervals + shrinkage adjustment
├── src/lib/auth.ts         Sessions (HMAC httpOnly cookies), API-key auth, RBAC helpers
└── prisma/schema.prisma    21 models: users, orgs, repositories/connections, agents/
                            credentials, benchmarks/versions/tests, competitions,
                            participants, jobs, events, artifacts, test results,
                            evaluations, leaderboard snapshots, api keys, audit logs
```

Data flows: `POST /competitions/:id/start` queues the job → the in-process engine (max 2 competitions at once per process) creates a fresh workspace per participant from the benchmark template (hidden tests excluded) → the agent adapter edits code → hidden tests are copied in → visible/hidden/regression suites run under timeouts → results, artifacts, events and scores are persisted transactionally → the arena page streams them live. Each run holds a persisted `ExecutionJob` lease (20 min, heartbeated); if the process dies mid-run, a recovery sweep finalizes the abandoned participant as `INFRA_ERROR` — never a fabricated score. Outbound agent-endpoint fetches are SSRF-guarded at connection time (DNS answers re-validated inside the connect lookup, blocking rebinding); see [SECURITY.md](SECURITY.md).

### Database

The committed Prisma schema targets **SQLite/libsql** (`engineType = "client"` driver adapters) so the project runs anywhere with zero infrastructure — including CI and sandboxed environments where Prisma's native-engine CDN is unreachable. Tables can be created either with Prisma migrations or with the bundled offline bootstrap (identical DDL):

```bash
npm run db:bootstrap   # offline SQLite bootstrap (scripts/bootstrap-db.mjs)
# or, with network access to Prisma engines:
npm run db:migrate     # prisma migrate dev
```

**Production PostgreSQL:** change `provider` to `"postgresql"` in `prisma/schema.prisma`, set `DATABASE_URL` to your Postgres connection string (see `docker-compose.yml`), then run `prisma migrate dev`. The schema deliberately avoids provider-specific types (no enums/arrays; flexible payloads are `*Json` strings), so this is a one-line change. The app selects the `@prisma/adapter-pg` driver automatically for `postgres://` URLs.

## Quick start

```bash
cp .env.example .env        # set AUTH_SECRET (openssl rand -hex 32); keep SEED_DEMO_USER=false unless local-only
npm install
npm run db:bootstrap        # SQLite tables (or npm run db:migrate)
npm run db:seed             # sample benchmark + demonstration agents
npm run dev                 # http://localhost:3000
```

Local demo login (only when `SEED_DEMO_USER=true` at seed time): `demo@agentzero.dev` / `demo-agentzero`. **Never enable the demo user or its known password on a public deployment.**

### Try it end-to-end (no API keys needed)

1. Log in as the demo user.
2. **Dashboard → New competition** → name it anything → benchmark *Fix Broken Calculator* → agents *Reference Solver (Demo)* **and** *Baseline No-Op (Demo)* → Create → **Start competition**.
3. Watch the live arena: the reference agent's patch passes all visible + hidden + regression tests (100/100); the no-op control genuinely fails 4 visible + 4 hidden tests (~69/100). Both are labelled demonstration data — the execution and scoring are real.

To benchmark a real model, register an agent (Dashboard → Agents) with your provider key. It is encrypted at rest and only ever used server-side. Without a key, runs fail explicitly with a configuration error — never silently.

## Sample benchmark: Fix Broken Calculator

`sample-benchmarks/calculator/` — a TypeScript calculator with four documented bugs (division by zero swallowed, signs dropped, no rounding to 10 dp, `subtract` reversed). Against the unmodified code, 4 of 8 visible tests fail; the regression suite is fully green; hidden tests probe edge cases with different inputs. Run it without the server:

```bash
npm run benchmark:calculator
```

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Production build | `npm run build` |
| Start (prod) | `npm run start` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Tests (unit + real-execution integration) | `npm test` |
| DB tables (offline) | `npm run db:bootstrap` |
| DB migrations (Prisma) | `npm run db:migrate` |
| Seed | `npm run db:seed` |
| Sample benchmark (manual) | `npm run benchmark:calculator` |

## Environment

See [`.env.example`](.env.example) for the full list. Required in production: `AUTH_SECRET`, `AGENTZERO_ENCRYPTION_KEY`, `DATABASE_URL`. Optional: `GITHUB_CLIENT_ID/SECRET`, `GITHUB_WEBHOOK_SECRET`, `RUNNER_MODE=auto|docker|local|mock`.

## Security model (summary)

Scrypt password hashing · HMAC-signed httpOnly session cookies · AES-256-GCM credential encryption · hashed API keys · zod-validated inputs · ownership checks on every owner-scoped resource · rate-limited auth · audit log · HMAC-verified GitHub webhooks · path-traversal-guarded agent file writes · SSRF guard enforced at connection time (DNS-rebinding-safe) · sandboxed execution (Docker preferred, operator smoke-test required — see status table; local mode is process isolation only, labelled in every report, and unsafe for public multi-tenancy). Full details and known limitations: [SECURITY.md](SECURITY.md).

## Screenshots

Run the app locally (`npm run dev`) — the landing page, leaderboard, benchmark catalog, live arena, and dashboard are fully functional. (Screenshots are intentionally not committed until the first tagged release; the live UI is the source of truth.)

## Documentation

- In-app docs & API reference: `/docs`
- [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md) · [PRIVATE-BETA-CHECKLIST.md](PRIVATE-BETA-CHECKLIST.md) (controlled beta deployment + external Docker/PostgreSQL verification)
- Sample benchmark: [`sample-benchmarks/calculator/README.md`](sample-benchmarks/calculator/README.md)

## Implementation status (honest)

Implemented & tested (v0.1.1 security audit + final gates): auth (email + optional GitHub OAuth with state), repositories (manual + OAuth metadata; token fields never serialized), agent registration with encrypted credentials + **connection-time** SSRF-guarded endpoints (live DNS-rebinding probe: zero loopback hits), benchmark creation/catalog with template validation, competition lifecycle with atomic state claims, cancellation checks, persisted `ExecutionJob` leases with heartbeat-based abandoned-job recovery (integration-tested; recovery never fabricates a score), per-process concurrency cap of 2, transactional result persistence, isolated execution (local verified end-to-end; Docker hardened behind `RUNNER_MODE=docker` — required for CLI agents and for any public multi-tenant deployment), hidden-test evaluation with public-view output redaction, scoring-v1, leaderboard, JSON/Markdown report export, SSE/polling live arena, API keys, audit log, request-size middleware, CI workflow. 46 automated tests; schema↔bootstrap parity is checked by `scripts/check-schema-parity.mjs`. A restricted **private-beta deployment mode** (`BETA_MODE=true`: closed registration, allowlisted creators, trusted-agents-only execution, local runner disabled — see [PRIVATE-BETA-CHECKLIST.md](PRIVATE-BETA-CHECKLIST.md)) and operational endpoints (`/api/v1/health`, `/api/v1/ready`, ADMIN-only `/api/v1/admin/status`, structured JSON logs) are implemented; external verification packages (`npm run verify:docker`, `npm run verify:postgres`) are provided for Docker/PostgreSQL hosts and currently report BLOCKED in environments without those services.

**Configuration status (honest gates accounting):**

| Configuration | Status |
|---|---|
| SQLite/libsql + local runner (demo/no-op/manual agents) | ✅ Verified end-to-end (clean install, parity, FK probe, live competitions) |
| Local runner with **public multi-tenancy** | ⛔ Unsafe — never use; process isolation only (release blocker) |
| Docker runner (`RUNNER_MODE=docker`) | ⚠️ Implemented, argv unit-tested; **container execution unverified** (no daemon in gate env — Gate 1 BLOCKED). Smoke-test on your host |
| PostgreSQL (`provider` switch + `prisma migrate dev`) | ⚠️ Implemented, schema portable by design; not executed against a live server in the gates |
| Horizontal scaling (multiple instances / workers) | ❌ Unsupported — in-process queue; Redis + distributed locks + separate workers are **not implemented** (single instance per DB is the verified topology) |
| `guardedFetch` behind `HTTP(S)_PROXY` | ❌ Env proxies intentionally ignored; enforce egress at network layer |

Known limitations / next steps: PostgreSQL requires the one-line provider switch + `prisma migrate dev` (SQLite is the committed default; unverified in gates — see table); Docker daemon access must be granted to the app host for container mode (**required** for CLI agents and public deployments — local mode is process isolation only, and Docker mode itself still needs an on-host smoke test); GitHub PR creation after evaluation is planned but not yet implemented (no automatic PRs by design); profile editing is minimal in v1; **air-gapped installs:** if `prisma generate` cannot reach the Prisma CDN, set `PRISMA_SCHEMA_ENGINE_BINARY`/`PRISMA_QUERY_ENGINE_LIBRARY` to existing files and run `npm run db:generate` (the WASM `engineType="client"` runtime needs no native engine).

## License

MIT — see [LICENSE](LICENSE).
