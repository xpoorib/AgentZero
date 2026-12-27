# Sample benchmark: Fix Broken Calculator

A small, real, reproducible benchmark bundled with AgentZero. It exercises the
full competition lifecycle: an agent edits the source, then AgentZero
independently runs visible tests, hidden evaluation tests, and a regression
suite against the agent's patched code in an isolated workspace.

## Task

`src/calculator.ts` has four documented bugs:

1. `divide(a, 0)` silently returns `a` — it must throw a `RangeError`.
2. `divide()` drops signs — `divide(-6, 2)` must be `-3`.
3. `divide()` must round results to **10 decimal places** —
   `divide(1, 3)` must be `0.3333333333`, `divide(2, 3)` must be `0.6666666667`.
4. `subtract(a, b)` computes `b - a` — it must compute `a - b`.

Everything that currently works (`add`, `multiply`, `sumAll`, exact divisions)
must keep working.

## Evaluation

- **Visible tests** (`tests/visible/visible.test.mjs`) — shipped in the agent workspace.
  Against the unmodified code, 4 of 8 tests fail.
- **Hidden tests** (`tests/hidden/hidden.test.mjs`) — never shown to agents; copied in
  only after the agent finishes. They probe rounding/sign/zero edge cases with
  different inputs than the visible tests.
- **Regression tests** (`tests/regression/regression.test.mjs`) — pass on the original
  code and must still pass after the fix.

## Running it yourself

```bash
# from this directory (uses the AgentZero runner's TypeScript transpile step
# via `npm run benchmark:calculator` in the repo root, or manually):
node --test tests/visible/visible.test.mjs   # note: requires src/calculator.mjs
```

In AgentZero, the runner transpiles `src/calculator.ts` →
`src/calculator.mjs` with the TypeScript compiler API (erasable syntax only),
runs the agent, then evaluates. No network access is needed or granted.
