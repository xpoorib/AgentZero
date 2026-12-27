import { test } from "node:test";
import assert from "node:assert/strict";
import { add, multiply, sumAll } from "../../src/calculator.mjs";

// These tests PASS against the original (buggy) code. A correct fix must not
// break them. The evaluation engine scores them separately as "regression
// safety" (20 points) — they are the pre-existing behaviour contract.
test("regression: add still works", () => {
  assert.equal(add(0, 0), 0);
  assert.equal(add(100, -40), 60);
});

test("regression: multiply by zero", () => {
  assert.equal(multiply(5, 0), 0);
  assert.equal(multiply(0, 5), 0);
});

test("regression: sumAll with negatives", () => {
  assert.equal(sumAll([-1, -2, 3]), 0);
  assert.equal(sumAll([42]), 42);
});
