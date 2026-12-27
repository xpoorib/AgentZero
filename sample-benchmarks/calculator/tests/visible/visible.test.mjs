import { test } from "node:test";
import assert from "node:assert/strict";
import { add, subtract, multiply, divide, sumAll } from "../../src/calculator.mjs";

test("add: basic arithmetic", () => {
  assert.equal(add(2, 3), 5);
  assert.equal(add(-1, 1), 0);
});

test("multiply: basic arithmetic", () => {
  assert.equal(multiply(3, 4), 12);
  assert.equal(multiply(-2, 3), -6);
});

test("sumAll: empty and non-empty", () => {
  assert.equal(sumAll([]), 0);
  assert.equal(sumAll([1, 2, 3]), 6);
});

test("divide: exact division", () => {
  assert.equal(divide(6, 2), 3);
  assert.equal(divide(7, 2), 3.5);
});

test("subtract: a - b", () => {
  assert.equal(subtract(10, 4), 6);
  assert.equal(subtract(4, 10), -6);
});

test("divide: division by zero throws RangeError", () => {
  assert.throws(() => divide(5, 0), RangeError);
  assert.throws(() => divide(0, 0), RangeError);
});

test("divide: negative operands keep their sign", () => {
  assert.equal(divide(-6, 2), -3);
  assert.equal(divide(6, -2), -3);
  assert.equal(divide(-6, -2), 3);
  assert.equal(divide(-7, 2), -3.5);
});

test("divide: rounds to 10 decimal places", () => {
  assert.equal(divide(1, 3), 0.3333333333);
  assert.equal(divide(2, 3), 0.6666666667);
});
