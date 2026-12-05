import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";

type NgnRateResponse = {
  result?: string;
  rates?: { NGN?: number };
  time_last_update_unix?: number;
};

const paystackInitializeSchema = z.object({
  status: z.literal(true),
  data: z.object({
    reference: z.string(),
    authorization_url: z.string().url(),
  }),
});

const paystackVerifySchema = z.object({
  status: z.literal(true),
  data: z.object({
    reference: z.string(),
    status: z.string(),
    amount: z.number().int().nonnegative(),
    currency: z.string(),
  }),
});

const nowPaymentsInvoiceSchema = z.object({
  id: z.union([z.string(), z.number()]),
  invoice_url: z.string().url(),
});

async function providerFetch(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function getNgnUsdRate() {
  const response = await providerFetch("https://open.er-api.com/v6/latest/USD", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not retrieve the current USD/NGN exchange rate.");
  const result = await response.json() as NgnRateResponse;
  const rate = result.rates?.NGN;
  const updatedAtSeconds = result.time_last_update_unix;
  if (
    result.result !== "success"
    || !rate
    || !Number.isFinite(rate)
    || !updatedAtSeconds
    || Date.now() - updatedAtSeconds * 1000 > 48 * 60 * 60 * 1000
  ) {
    throw new Error("The current USD/NGN exchange rate is unavailable or stale.");
  }
  return { rate, updatedAt: new Date(updatedAtSeconds * 1000).toISOString() };
}

export function ngnKoboForUsd(usdCents: number, rate: number) {
  if (!Number.isSafeInteger(usdCents) || usdCents <= 0 || !Number.isFinite(rate) || rate <= 0) {
    throw new Error("Invalid price or exchange rate.");
  }
  const amount = Math.round(usdCents * rate);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Converted NGN amount is invalid.");
  return amount;
}

function appUrl(path: string) {
  const origin = process.env.NEXTAUTH_URL;
  if (!origin) throw new Error("NEXTAUTH_URL must be configured for payment callbacks.");
  return new URL(path, origin).toString();
}

export function isNowPaymentsConfigured() {
  if (!process.env.NOWPAYMENTS_API_KEY || !process.env.NOWPAYMENTS_IPN_SECRET) return false;
  try {
    const url = new URL(process.env.NEXTAUTH_URL ?? "");
    return url.protocol === "https:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  } catch {
    return false;
  }
}

function secureProviderUrl(value: string, hostname: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.hostname !== hostname) {
    throw new Error("Payment provider returned an unexpected checkout URL.");
  }
  return url.toString();
}

export async function createPaystackCheckout(input: {
  reference: string;
  email: string;
  amountNgnKobo: number;
}) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error("Paystack is not configured on the server.");

  const response = await providerFetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountNgnKobo,
      currency: "NGN",
      reference: input.reference,
      callback_url: appUrl(`/top-up?reference=${encodeURIComponent(input.reference)}`),
    }),
  });
  const body = await response.json().catch(() => null);
  const result = paystackInitializeSchema.safeParse(body);
  if (!response.ok || !result.success || result.data.data.reference !== input.reference) {
    throw new Error("Could not initialize Paystack checkout.");
  }
  return secureProviderUrl(result.data.data.authorization_url, "checkout.paystack.com");
}

export async function createNowPaymentsInvoice(input: {
  reference: string;
  usdCents: number;
  packLabel: string;
}) {
  const apiKey = process.env.NOWPAYMENTS_API_KEY;
  if (!apiKey || !process.env.NOWPAYMENTS_IPN_SECRET) {
    throw new Error("NOWPayments is not configured on the server.");
  }
  const callbackUrl = appUrl("/api/payments/nowpayments/webhook");
  if (!isNowPaymentsConfigured()) {
    throw new Error("NOWPayments requires NEXTAUTH_URL to be a publicly reachable HTTPS URL.");
  }
  const returnUrl = appUrl(`/top-up?reference=${encodeURIComponent(input.reference)}`);
  const cancelUrl = appUrl(`/top-up?reference=${encodeURIComponent(input.reference)}&cancelled=1`);
  const response = await providerFetch("https://api.nowpayments.io/v1/invoice", {
    method: "POST",
    headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      price_amount: input.usdCents / 100,
      price_currency: "usd",
      order_id: input.reference,
      order_description: `${input.packLabel} Studio time`,
      ipn_callback_url: callbackUrl,
      success_url: returnUrl,
      cancel_url: cancelUrl,
    }),
  });
  const body = await response.json().catch(() => null);
  const result = nowPaymentsInvoiceSchema.safeParse(body);
  if (!response.ok || !result.success) throw new Error("Could not initialize NOWPayments checkout.");
  return {
    invoiceId: String(result.data.id),
    checkoutUrl: secureProviderUrl(result.data.invoice_url, "nowpayments.io"),
  };
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [
      key,
      sortJson((value as Record<string, unknown>)[key]),
    ]));
  }
  return value;
}

export function verifyNowPaymentsSignature(payload: unknown, signature: string, secret: string) {
  if (!/^[a-f\d]{128}$/i.test(signature)) return false;
  const digest = createHmac("sha512", secret).update(JSON.stringify(sortJson(payload))).digest();
  const supplied = Buffer.from(signature, "hex");
  return digest.length === supplied.length && timingSafeEqual(digest, supplied);
}

export function verifyPaystackSignature(rawBody: string, signature: string | null, secret: string) {
  if (!signature || !/^[a-f\d]{128}$/i.test(signature)) return false;
  const digest = createHmac("sha512", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  return digest.length === supplied.length && timingSafeEqual(digest, supplied);
}

export async function completeTopUp(reference: string, providerTransactionId: string) {
  return db.$transaction(async (tx) => {
    const topUp = await tx.usageTopUp.findUnique({ where: { reference } });
    if (!topUp || topUp.status === "COMPLETED" || topUp.status === "FAILED") return false;

    const claimed = await tx.usageTopUp.updateMany({
      where: { id: topUp.id, status: { in: ["PENDING", "EXPIRED"] } },
      data: { status: "COMPLETED", providerTransactionId, completedAt: new Date() },
    });
    if (claimed.count !== 1) return false;

    const wallet = await tx.usageWallet.upsert({
      where: { userId: topUp.userId },
      create: { userId: topUp.userId, purchasedSeconds: topUp.purchasedSeconds },
      update: { purchasedSeconds: { increment: topUp.purchasedSeconds } },
    });
    await tx.usageLedgerEntry.create({
      data: {
        userId: topUp.userId,
        kind: "PURCHASE",
        bucket: "PURCHASED",
        seconds: topUp.purchasedSeconds,
        balanceAfter: wallet.purchasedSeconds,
      },
    });
    return true;
  });
}

export async function verifyAndCompletePaystackTopUp(reference: string) {
  const topUp = await db.usageTopUp.findUnique({ where: { reference } });
  if (!topUp || topUp.provider !== "PAYSTACK" || topUp.status === "COMPLETED" || topUp.status === "FAILED") return false;
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error("Paystack is not configured on the server.");

  const response = await providerFetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store" },
  );
  const body = await response.json().catch(() => null);
  const result = paystackVerifySchema.safeParse(body);
  if (!response.ok || !result.success) throw new Error("Could not verify Paystack transaction.");
  const transaction = result.data.data;
  if (
    transaction.status !== "success"
    || transaction.reference !== topUp.reference
    || transaction.currency !== "NGN"
    || transaction.amount !== topUp.amountNgnKobo
  ) return false;

  return completeTopUp(topUp.reference, transaction.reference);
}
