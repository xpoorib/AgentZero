import { test } from "node:test";
import assert from "node:assert/strict";
import { subtract, divide } from "../../src/calculator.mjs";

// Hidden evaluation tests. These are NEVER copied into an agent workspace and
// never shown to agents. They guard against fixes that only satisfy the
// visible tests (e.g. special-casing divide(1,3)).
test("hidden: divide rounding edge cases", () => {
  assert.equal(divide(1, 7), 0.1428571429);
  assert.equal(divide(10, 3), 3.3333333333);
  assert.equal(divide(100, 7), 14.2857142857);
});

test("hidden: divide sign edge cases", () => {
  assert.equal(divide(-1, 3), -0.3333333333);
  assert.equal(divide(1, -3), -0.3333333333);
  assert.equal(divide(-9, -3), 3);
});

test("hidden: divide by zero always throws, for any numerator", () => {
  assert.throws(() => divide(12345, 0), RangeError);
  assert.throws(() => divide(-5, 0), RangeError);
  assert.throws(() => divide(0.5, 0), RangeError);
});

test("hidden: subtract is not commutative", () => {
  assert.equal(subtract(0, 5), -5);
  assert.equal(subtract(5, 0), 5);
  assert.equal(subtract(-3, -8), 5);
});

test("hidden: divide(0, x) is 0 for non-zero x", () => {
  assert.equal(divide(0, 5), 0);
  assert.equal(divide(0, -5), 0);
});
