import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json } from "@/lib/api";
import { completeTopUp, verifyNowPaymentsSignature } from "@/services/top-ups";

const webhookSchema = z.object({
  payment_status: z.string(),
  order_id: z.string().nullish(),
  invoice_id: z.union([z.string(), z.number()]).nullish(),
  payment_id: z.union([z.string(), z.number()]).nullish(),
  price_amount: z.union([z.string(), z.number()]).optional(),
  price_currency: z.string().optional(),
}).passthrough();

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 64_000) return fail("Webhook payload is too large.", 413);

  const secret = process.env.NOWPAYMENTS_IPN_SECRET?.trim();
  if (!secret) return fail("NOWPayments webhook is not configured.", 503);
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return fail("Webhook payload is too large.", 413);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return fail("Invalid webhook payload.");
  }
  if (!verifyNowPaymentsSignature(payload, request.headers.get("x-nowpayments-sig") ?? "", secret)) {
    return fail("Invalid webhook signature.", 401);
  }
  const parsed = webhookSchema.safeParse(payload);
  if (!parsed.success) return fail("Invalid webhook payload.");

  const notification = parsed.data;
  if (!notification.order_id && (notification.invoice_id === undefined || notification.invoice_id === null)) {
    return fail("Webhook has no top-up reference.");
  }

  try {
    const topUp = notification.order_id
      ? await db.usageTopUp.findUnique({ where: { reference: notification.order_id } })
      : await db.usageTopUp.findFirst({ where: { providerTransactionId: String(notification.invoice_id) } });
    if (!topUp || topUp.provider !== "NOWPAYMENTS") return fail("Top-up not found.", 404);
    if (notification.order_id && notification.order_id !== topUp.reference) {
      return fail("Top-up reference mismatch.", 400);
    }
    if (
      notification.invoice_id !== undefined
      && notification.invoice_id !== null
      && topUp.providerTransactionId !== String(notification.invoice_id)
    ) {
      return fail("Invoice reference mismatch.", 400);
    }

    if (notification.payment_status === "finished") {
      const amountCents = Number(notification.price_amount) * 100;
      if (
        notification.price_currency?.toLowerCase() !== "usd"
        || !Number.isFinite(amountCents)
        || Math.round(amountCents) !== topUp.usdCents
      ) {
        console.error("NOWPayments finished payment did not match the top-up amount", topUp.reference);
        return fail("Payment amount does not match the selected pack.", 400);
      }
      await completeTopUp(topUp.reference, topUp.providerTransactionId ?? String(notification.payment_id ?? topUp.reference));
    } else if (notification.payment_status === "expired" || notification.payment_status === "failed") {
      await db.usageTopUp.updateMany({
        where: { id: topUp.id, status: "PENDING" },
        data: { status: notification.payment_status === "expired" ? "EXPIRED" : "FAILED" },
      });
    }
    return json({ received: true });
  } catch (error) {
    console.error("NOWPayments webhook processing failed", error);
    return fail("Could not process NOWPayments notification.", 503);
  }
}
