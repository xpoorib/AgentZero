# AgentZero v0.1.1 — release notes (prepared, NOT yet published)

**Release title:** AgentZero v0.1.1 — Security hardening (SSRF guard, sandbox isolation fixes, race-safe compete lifecycle)

> Status: prepared after independent audit. Do not publish until the maintainer
> confirms GitHub release permissions and authorizes the push/tag.

## Summary

v0.1.1 is a security-and-reliability patch release over v0.1.0. No features were
removed; the public API and scoring-v1 are unchanged. It fixes confirmed issues
found by a live audit (SSRF to internal endpoints, secret-field serialization in
repository connections, hidden-test output leakage in public results, Docker
image selection from benchmark records, competition start races) and hardens
the sandbox paths.

## Fixed (security)
- **SSRF:** all outbound fetches to user-configured agent endpoints now pass an SSRF guard — private/loopback/link-local and cloud-metadata targets (169.254.169.254, 100.100.100.100, metadata.google.internal) are blocked, redirect hops re-validated. `ALLOW_PRIVATE_AGENT_ENDPOINTS=true` explicitly opts into local LLM servers; metadata stays blocked regardless.
- **Secret exposure:** repository connection objects no longer serialize token fields (explicit selects); hidden-test failure output and raw patch text are redacted for non-owner public viewers.
- **Docker sandbox:** image is operator-controlled (`AGENTZERO_SANDBOX_IMAGE`, default `node:22-alpine`) — benchmark records can no longer choose images; `--cap-drop=ALL`, `--security-opt=no-new-privileges`, read-only rootfs + tmpfs, clamped CPU/memory.
- **CLI agents require the Docker runner**; refused in local mode (no arbitrary shell on the host).
- **GitHub OAuth** anti-CSRF `state`, validated/encoded repo path segments.
- **Auth:** login timing equalisation, per-email rate limits, forwarded headers trusted only with `TRUST_PROXY=true`.
- **Workspace:** symlinks excluded from template copies, symlink-aware write guard, symlink patches refused, CPU `ulimit` best-effort locally, loud local-mode startup warning.
- **Middleware:** 2 MiB body cap on `/api/*` + security headers.
- **zod 4.6.7** (fixes GHSA-mrhx-c7xc-m3w5).

## Reliability
- Atomic competition claims (no duplicate execution on double-start), cancellation honoured between participants, truthful infra-vs-agent failure classification, persisted `ExecutionJob` rows.
- SSE/events 404 for unknown competitions; streams time-boxed to 10 minutes.
- `postinstall: prisma generate` for one-command fresh installs.

## Installation (fresh)
```bash
git clone https://github.com/xpoorib/AgentZero.git && cd AgentZero
cp .env.example .env   # set AUTH_SECRET (openssl rand -hex 32)
npm ci
npm run db:bootstrap   # SQLite (or npm run db:migrate)
npm run db:seed
npm run build && npm run start   # or: npm run dev
```
Air-gapped note: if `prisma generate` cannot reach the Prisma CDN, set `PRISMA_SCHEMA_ENGINE_BINARY`/`PRISMA_QUERY_ENGINE_LIBRARY` to existing files and run `npm run db:generate` (the WASM `engineType="client"` runtime needs no native engine). Docker-host deployments: also set `RUNNER_MODE=docker`.

## Upgrade from v0.1.0
```bash
git pull
npm ci            # runs prisma generate via postinstall; includes zod v4
npm run db:bootstrap   # idempotent; or npm run db:migrate for existing DBs
npm run build && npm run start
```
No database migration is required (no schema changes in v0.1.1). Existing credentials remain valid; existing competitions/results are unaffected.

## Known limitations (unchanged in v0.1.1)
- **Public multi-tenant deployments MUST use `RUNNER_MODE=docker`.** The local runner is process isolation only: agent-generated code executes with the app user's privileges during evaluation (scrubbed env, timeouts, CPU ulimit, but no container boundary, no effective memory cap). This is documented as a release blocker for that deployment shape in SECURITY.md.
- PostgreSQL via one-line Prisma provider switch + `prisma migrate dev` (SQLite/libsql is the committed default).
- In-process job queue; in-memory per-instance rate limiter.
- GitHub PR creation after evaluation not yet implemented (never automatic by design).
- Remaining `npm audit` highs are build/generate-time only (postcss via Next.js, prisma tooling) — tracked by Dependabot; no known runtime-exploitable path.

## Security notes
See SECURITY.md (threat model, SSRF policy, public-by-design competition visibility with redaction, Docker requirements) and CHANGELOG.md [0.1.1].

## Verification performed
28 automated tests (unit + real-execution integration), lint/typecheck clean, production build passes, clean-install simulation from a fresh copy (install → bootstrap → seed → build → start → login), and live attack probes re-run against the patched build (SSRF blocked at creation and runtime with zero listener hits; redaction verified anon-vs-owner; CLI-in-local refused; repo payloads token-free; duplicate-start rejected; oversized body 413).
