/**
 * Calculator library — sample benchmark "Fix Broken Calculator".
 *
 * KNOWN BUGS (intentional, for the benchmark):
 *  1. divide(a, 0) silently returns `a` instead of throwing RangeError.
 *  2. divide() drops the sign: divide(-6, 2) returns 3 instead of -3.
 *  3. divide() does not round: divide(1, 3) returns 0.3333333333333333
 *     instead of 0.3333333333 (10 decimal places).
 *  4. subtract(a, b) computes b - a.
 */

export function add(a: number, b: number): number {
  return a + b;
}

export function subtract(a: number, b: number): number {
  // BUG 4: operands reversed.
  return b - a;
}

export function multiply(a: number, b: number): number {
  return a * b;
}

export function divide(a: number, b: number): number {
  // BUG 1: division by zero is silently swallowed.
  if (b === 0) {
    return a;
  }
  // BUG 2: sign is discarded.
  // BUG 3: result is not rounded to 10 decimal places.
  return Math.abs(a) / Math.abs(b);
}

/** Sum of all numbers; empty input returns 0. */
export function sumAll(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}
