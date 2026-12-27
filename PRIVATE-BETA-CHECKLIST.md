# AgentZero — Private Beta Checklist

Exact deployment requirements for a **controlled private beta**. This is not a
public-release checklist: AgentZero is **NOT READY FOR PUBLIC RELEASE**
(Docker execution and PostgreSQL execution were not verified in the
development environment — see §2). A private beta is acceptable only when
every item below is satisfied on the deployment host.

## 1. Host requirements

- Linux host with **Docker Engine + Compose v2** installed and running; the
  user running the app must be able to reach the daemon (`docker version`
  succeeds) OR the app runs on the host directly (preferred for the sandbox
  runner — see §3).
- Node.js 22+, npm 10+.
- Outbound access to pull the sandbox image (or pre-pulled image, §3).
- ≥2 CPU / 4 GB RAM free for beta load (limits are clamped per container:
  CPU ≤4, memory ≤4096 MiB, applied per participant run).

## 2. External verification — REQUIRED before any beta traffic

Run on the deployment host, in a fresh checkout of the beta commit:

```bash
npm ci
# Docker sandbox — exercises the real runner against real containers:
npm run verify:docker            # exit 0 = PASS · 1 = FAIL · 3 = BLOCKED
cat docker-verification-report.json
test $? -eq 0                    # must be 0; BLOCKED (3) means STOP

# PostgreSQL — throwaway test instance:
docker compose -f docker-compose.postgres-test.yml up -d
docker compose -f docker-compose.postgres-test.yml ps        # wait for (healthy)
npm run verify:postgres          # exit 0 = PASS · 1 = FAIL · 3 = BLOCKED/PENDING
cat postgres-verification-report.json
docker compose -f docker-compose.postgres-test.yml down -v
```

**Go criteria:** `verify:docker` verdict **PASS** (all 15 checks, incl.
timeout-enforcement and cancellation leaving no orphaned containers).
If timeout/cancellation FAIL, beta is **NO-GO** until the runner kills
containers by identity — do not work around by accepting orphans.
`verify:postgres` PASS is required before using PostgreSQL (§5);
BLOCKED means PostgreSQL execution is still PENDING — either run it or
take the conscious SQLite decision in §5 and record it.

After verification, run one real competition end-to-end in Docker mode
(sample benchmark, Reference + No-Op demo agents) and confirm scores
(100 / ≈69.23) and abandoned-workspace cleanup on the host.

## 3. Sandbox image & runner posture

- Pin the image: `AGENTZERO_SANDBOX_IMAGE=node:22-alpine` (or your vetted
  image, preferably by digest `…@sha256:<digest>`). Pull it in advance:
  `docker pull "$AGENTZERO_SANDBOX_IMAGE"`.
- `RUNNER_MODE=docker` explicitly. **Never `auto` in beta** (auto may fall
  back to the host-privilege local runner — beta mode refuses local
  execution, but explicit `docker` fails loud and early instead).
- The Docker socket is **not** mounted by the stock `docker-compose.yml`.
  For the sandbox runner either run the app on the host with daemon access,
  or consciously add the socket mount and accept that daemon access ≈ host
  root — restrict who/what can reach the app accordingly.
- `BETA_ALLOW_LOCAL_RUNNER=false` (default). Setting it `true` re-enables
  host-privilege execution and voids the beta safety posture (§4).

## 4. Beta configuration (`.env`)

```bash
cp .env.example .env
# Secrets — generate, never reuse examples:
#   AUTH_SECRET: openssl rand -hex 32
#   AGENTZERO_ENCRYPTION_KEY: openssl rand -hex 32
DATABASE_URL="file:./prod.db"                  # or PostgreSQL per §5
RUNNER_MODE="docker"
AGENTZERO_SANDBOX_IMAGE="node:22-alpine"
TRUST_PROXY="false"                            # true ONLY behind a header-stripping proxy
ALLOW_PRIVATE_AGENT_ENDPOINTS="false"
SEED_DEMO_USER="false"                         # NEVER true on a beta host
# Beta restrictions:
BETA_MODE="true"
BETA_ALLOW_REGISTRATION="false"
BETA_ALLOWED_COMPETITION_CREATORS="you@example.com"
BETA_ALLOWED_BENCHMARK_CREATORS="you@example.com"
BETA_TRUSTED_AGENT_KINDS="REFERENCE_DEMO,NOOP_DEMO,MANUAL_PATCH"
BETA_TRUSTED_AGENT_IDS=""                      # add reviewed endpoint agents BY ID ONLY
BETA_ALLOW_LOCAL_RUNNER="false"
# Optional clampable limits:
AGENTZERO_MAX_CONCURRENT_COMPETITIONS="2"      # 1..16
AGENTZERO_JOB_LEASE_MS="1200000"               # 60000..7200000
```

Provision users by seeding an ADMIN (`ADMIN_EMAIL`/`ADMIN_PASSWORD` via
`npm run db:seed`, then unset them), then create beta users directly in the
DB or by briefly opening registration under change control. With
registration closed, GitHub OAuth admits only pre-existing accounts.

## 5. Database decision (pick one, consciously)

- **SQLite/libsql (verified):** single app instance per DB file. Back up
  `prod.db` (+ WAL) before every deploy. Fine for a small closed beta.
- **PostgreSQL (pending until `verify:postgres` PASSes on your host):**
  change `provider` to `"postgresql"` in `prisma/schema.prisma`, set
  `DATABASE_URL=postgresql://…`, apply DDL (`npx prisma migrate diff
  --from-empty --to-schema-datamodel prisma/schema.prisma --script` to
  review, then `npx prisma db push` for a fresh beta DB), re-run the §2
  end-to-end competition. The app selects the pg driver by URL scheme.
- Either way: **exactly one app instance per database.** The queue is
  in-process (cap + recovery sweeps are per-process); Redis/distributed
  workers are not implemented. Don't scale out until they are.

## 6. Beta gate smoke tests (must all behave)

```bash
# Registration closed:
curl -s -X POST $APP/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"email":"x@y.z","password":"long-enough-password"}'        # → 403 REGISTRATION_CLOSED
# Non-allowlisted competition creation (as a normal beta USER):     # → 403 BETA_RESTRICTED (audited)
# Start with an untrusted agent kind (e.g. CLI):                    # → 403 AGENT_NOT_TRUSTED (audited)
# RUNNER_MODE=local + BETA_MODE=true start attempt:                 # → 403 LOCAL_RUNNER_DISABLED (audited)
curl -s $APP/api/v1/health                                        # → 200 degraded only if DB down
curl -s $APP/api/v1/ready                                         # → ready + queue acceptance
curl -s $APP/api/v1/admin/status                                  # → 403 for non-ADMIN; 200 for ADMIN
```

## 7. Operations

- Logs are structured JSON lines (secret-redacted): watch for
  `jobs.recovered_abandoned`, `jobs.recovery_failed`, `competition.failed`,
  `beta.local_runner_blocked`.
- Monitor: `expiredLeases > 0` sustained, `failedJobs` growth rate,
  `competitions.QUEUED` depth (`/api/v1/admin/status`, ADMIN-only;
  `/api/v1/ready` for uptime checks). No secrets are exposed by either.
- Review the audit log for `beta.*_denied` events after any incident.
- Restart safety: killed processes leave leases that the recovery sweep
  finalizes as `INFRA_ERROR` (no fabricated scores) within one lease period.

## 8. Known remaining risks (accepted explicitly for beta)

- Container-escape resistance is bounded by the §2 checks; it is not a
  proof. Treat the host as potentially hostile-adjacent: keep it patched,
  no other sensitive workloads on the same daemon.
- Beta competitions/results are public-by-design views (hidden-test output
  and patch text redacted for non-owners). Run beta benchmarks whose
  contents may be published.
- Single-instance capacity: queue cap is small (default 2); expect queueing.
- Sessions are stateless (7-day); no per-session revocation yet.
- SSE streams are unauthenticated by design for public competitions
  (existence-checked, 10-minute cap, redacted payloads).

## 9. Go / No-Go

- [ ] `npm run verify:docker` exit 0 (report archived)
- [ ] Docker-mode sample competition: Reference 100, No-Op ≈69.23, workspaces cleaned
- [ ] `npm run verify:postgres` PASS **or** signed-off SQLite decision (§5)
- [ ] `.env` per §4 (strong secrets, beta flags, pinned image, demo user off)
- [ ] §6 smoke tests behave (403s + audits, health/ready/admin)
- [ ] Backups taken; rollback = previous commit + DB restore rehearsed
- [ ] TLS termination in front of the app (`TRUST_PROXY` set correctly)
