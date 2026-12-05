import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateUsageDebit } from "./usage-billing";

test("usage consumes trial seconds before purchased time", () => {
  assert.deepEqual(calculateUsageDebit(3, 10, 5), {
    trialSeconds: 3,
    purchasedSeconds: 2,
    chargedSeconds: 5,
    trialRemaining: 0,
    purchasedRemaining: 8,
  });
});

test("usage debit never exceeds available wallet time", () => {
  assert.deepEqual(calculateUsageDebit(2, 1, 10), {
    trialSeconds: 2,
    purchasedSeconds: 1,
    chargedSeconds: 3,
    trialRemaining: 0,
    purchasedRemaining: 0,
  });
});

test("invalid or fractional debits are safely rounded down", () => {
  assert.deepEqual(calculateUsageDebit(-1, 4, 2.9), {
    trialSeconds: 0,
    purchasedSeconds: 2,
    chargedSeconds: 2,
    trialRemaining: 0,
    purchasedRemaining: 2,
  });
});
