import { test } from "node:test";
import assert from "node:assert/strict";
import { settle } from "../src/model.ts";

// Compare individual receipts in six-decimal token units. Checking only the
// final amount would miss a retry that pays the wrong share on each pass.
const units = (n: number) => Math.round(n * 1_000_000);

test("4,999 eligible units preserve fractional receipts across retries", () => {
  for (const [mode, first, second, unpaid] of [
    ["Full", 999_800_000, 0, 0],
    ["Half", 499_900_000, 499_900_000, 0],
    ["Zero", 0, 999_800_000, 0],
    ["Neither pass", 0, 0, 999_800_000],
  ] as const) {
    const result = settle(4999, true, mode);
    assert.deepEqual(
      [result.first, result.second, result.unpaid].map(units),
      [first, second, unpaid],
      mode,
    );
    assert.equal(units(result.refund), unpaid ? 0 : 1_800_200_000, mode);
  }
});

test("a single report keeps the refund withheld even after a successful retry", () => {
  const result = settle(5000, false, "Zero");
  assert.equal(result.second, 2000);
  assert.equal(result.unpaid, 0);
  assert.equal(result.released, false);
  assert.equal(result.refund, 0);
});
