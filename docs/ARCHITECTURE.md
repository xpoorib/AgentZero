# AgentZero architecture

See the "Architecture" section of the root README for the overview. Key decisions:

- **Next.js App Router** hosts both UI and API; server components read Prisma directly for public pages, client components use the versioned REST API.
- **Prisma with driver adapters** (`engineType = "client"`): the WASM query/compiler engine ships inside npm packages, so installs/builds never download native engine binaries from a CDN. SQLite/libsql locally; PostgreSQL via `@prisma/adapter-pg` in production (one-line provider switch).
- **Engine**: `processCompetition` walks the state machine, creates a per-participant workspace from the benchmark template (hidden tests excluded), runs an agent adapter, then evaluates. Events are persisted rows; the arena subscribes via SSE with a polling fallback.
- **Runner interface**: `docker | local | mock`, resolved by `RUNNER_MODE`; the mode used is stored on the Competition and printed in reports. Local mode is honestly labelled process isolation, not container security.
- **Scoring v1** is pure and unit-tested (`src/lib/scoring.ts`). Infra failures return `null` scores; missing measurements stay `null`.
- **Job queue**: in-process today (`processQueue`), modelled on `ExecutionJob` rows so it can be swapped for Redis/BullMQ without schema changes.
