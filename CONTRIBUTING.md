# Contributing to AgentZero

Thanks for helping build trustworthy AI-agent evaluation. Please read this first — AgentZero's core rule is **never fake a result**: mocked execution must be labelled mock, demo agents must be labelled demo, and missing measurements stay `null`, never `0`.

## Setup

```bash
cp .env.example .env     # set a real AUTH_SECRET locally
npm install
npm run db:bootstrap     # or npm run db:migrate
npm run db:seed          # optional: sample benchmark + demo agents
npm run dev
```

## Before opening a PR

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

All four must pass. CI (`.github/workflows/ci.yml`) runs the same pipeline.

## Guidelines

- **TypeScript strict** everywhere; no `any` without a comment explaining why.
- Keep the adapter/runner interfaces provider-independent — provider-specific behaviour belongs in `src/lib/agents.ts`, sandbox mechanics in `src/lib/runner.ts`, scoring in `src/lib/scoring.ts`.
- New API routes: zod-validate inputs, authenticate, check ownership (`assertCanAccessOwned`), audit security-relevant actions, return `{ error: { code, message } }` on failure (throw `ApiError`).
- New tests: unit tests for pure logic; integration tests must execute for real in temp workspaces (see `tests/integration/calculator-pipeline.test.ts`) and clean up after themselves.
- Scoring changes require a version bump (`scoring-v2`), migration notes in CHANGELOG, and updated docs in `/docs`.
- Never commit secrets, `.env`, database files, or generated Prisma client output (`generated/` is gitignored — run `npm run db:generate` after pulling schema changes).

## Benchmarks

To add a benchmark template: create `sample-benchmarks/<name>/` with `src/`, `tests/visible/`, `tests/regression/`, `tests/hidden/`, and a README stating the bugs/task. At least one visible test must fail on the starting code; the regression suite must pass on it. Hidden tests must use different inputs than visible ones.

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
