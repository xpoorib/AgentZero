# AgentZero architecture

See the "Architecture" section of the root README for the overview. Key decisions:

- **Next.js App Router** hosts both UI and API; server components read Prisma directly for public pages, client components use the versioned REST API.
- **Prisma with driver adapters** (`engineType = "client"`): the WASM query/compiler engine ships inside npm packages, so installs/builds never download native engine binaries from a CDN. SQLite/libsql locally; PostgreSQL via `@prisma/adapter-pg` in production (one-line provider switch).
- **Engine**: `processCompetition` walks the state machine, creates a per-participant workspace from the benchmark template (hidden tests excluded), runs an agent adapter, then evaluates. Events are persisted rows; the arena subscribes via SSE with a polling fallback.
- **Runner interface**: `docker | local | mock`, resolved by `RUNNER_MODE`; the mode used is stored on the Competition and printed in reports. Local mode is honestly labelled process isolation, not container security.
- **Scoring v1** is pure and unit-tested (`src/lib/scoring.ts`). Infra failures return `null` scores; missing measurements stay `null`.
- **Job queue**: in-process today (`processQueue`), modelled on `ExecutionJob` rows so it can be swapped for Redis/BullMQ without schema changes. At most 2 competitions run concurrently per process (`MAX_CONCURRENT_COMPETITIONS`).

## Execution jobs, leases, recovery (Gate 3)

Each participant run persists an `ExecutionJob` (AGENT_RUN, then EVALUATE) with `status`, `attempts`, and a `lockedAt` lease timestamp. The running phase heartbeats the lease (20-minute `JOB_LEASE_MS`); a recovery sweep (`recoverAbandonedJobs`) finalizes jobs whose lease expired — participant → `INFRA_ERROR`, job → `FAILED` with reason, and `finalizeCompetitionIfTerminal` closes the competition (FAILED if nothing scored, with the error recorded). No score is ever fabricated by recovery. Test results are persisted in one transaction per participant, and evaluation + participant status in another, so a crash mid-write cannot leave half-written results.

**Not implemented (designed-for):** Redis/BullMQ durable queue, distributed locks, and separate worker processes. Until those land, the verified topology is **one app instance per database**: atomic DRAFT→QUEUED / QUEUED→PREPARING claims are database-level (so double-starts stay impossible even if misconfigured), but the concurrency cap and recovery sweep are per-process.

## Outbound fetch guard (Gate 2)

`src/lib/urlguard.ts` enforces SSRF policy twice per call: pre-flight resolution (`assertSafeOutboundUrl`) and again **inside the connection lookup** (`guardedFetch` passes `makeGuardedLookup()` to undici's `Agent` connect options). Any private/loopback/link-local/reserved or metadata answer — including one member of a mixed answer set, or an IPv4-mapped IPv6 address — refuses the connection before bytes are sent, closing DNS-rebinding TOCTOU. Redirect hops are followed manually in `agents.ts` and re-enter `guardedFetch`. Metadata IPs/hosts are blocked even when `ALLOW_PRIVATE_AGENT_ENDPOINTS=true`. Limitation: direct connections only; `HTTP(S)_PROXY` env proxies are intentionally ignored (enforce egress at the network layer if your deployment requires a proxy).

## Sandbox runner (Gate 1)

Docker argv is built by the pure `buildDockerArgs` in `src/lib/runner.ts` and unit-tested: operator-only image (`AGENTZERO_SANDBOX_IMAGE`), `--network none`, `--cap-drop=ALL`, `no-new-privileges`, `--read-only` rootfs with bounded tmpfs, clamped CPU/memory/pids, workspace bind mount, `--rm`. **Gate 1 status: BLOCKED in the gate environment** — no Docker daemon/socket/Compose was available, so no container was ever started there; do not read the unit tests as proof of container-escape resistance. `RUNNER_MODE=docker` must be smoke-tested on the deployment host. Local mode remains process isolation only and is unsafe for public multi-tenancy.
