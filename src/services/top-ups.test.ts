import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  ngnKoboForUsd,
  verifyNowPaymentsSignature,
  verifyPaystackSignature,
} from "./top-ups";

test("USD cents convert to rounded NGN kobo", () => {
  assert.equal(ngnKoboForUsd(599, 1500), 898_500);
  assert.throws(() => ngnKoboForUsd(0, 1500));
  assert.throws(() => ngnKoboForUsd(599, Number.NaN));
});

test("Paystack signatures are checked against the exact raw body", () => {
  const body = '{"event":"charge.success","data":{"reference":"ref"}}';
  const secret = "test-secret";
  const signature = createHmac("sha512", secret).update(body).digest("hex");
  assert.equal(verifyPaystackSignature(body, signature, secret), true);
  assert.equal(verifyPaystackSignature(`${body} `, signature, secret), false);
});

test("NOWPayments signature canonicalizes object keys before verification", () => {
  const payload = { z: "last", nested: { b: 2, a: 1 }, a: "first" };
  const canonical = '{"a":"first","nested":{"a":1,"b":2},"z":"last"}';
  const secret = "test-secret";
  const signature = createHmac("sha512", secret).update(canonical).digest("hex");
  assert.equal(verifyNowPaymentsSignature(payload, signature, secret), true);
  assert.equal(verifyNowPaymentsSignature({ ...payload, a: "changed" }, signature, secret), false);
});
