import { z } from "zod";
import { fail, json } from "@/lib/api";
import { verifyAndCompletePaystackTopUp, verifyPaystackSignature } from "@/services/top-ups";

const eventSchema = z.object({
  event: z.string(),
  data: z.object({ reference: z.string().min(1) }),
});

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 64_000) return fail("Webhook payload is too large.", 413);

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return fail("Paystack webhook is not configured.", 503);
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return fail("Webhook payload is too large.", 413);
  if (!verifyPaystackSignature(rawBody, request.headers.get("x-paystack-signature"), secret)) {
    return fail("Invalid webhook signature.", 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return fail("Invalid webhook payload.");
  }
  const event = eventSchema.safeParse(payload);
  if (!event.success) return fail("Invalid webhook payload.");
  if (event.data.event !== "charge.success") return json({ received: true });

  try {
    const completed = await verifyAndCompletePaystackTopUp(event.data.data.reference);
    if (!completed) console.warn("Paystack success event did not match a pending top-up", event.data.data.reference);
    return json({ received: true });
  } catch (error) {
    console.error("Paystack webhook processing failed", error);
    return fail("Could not verify Paystack payment.", 503);
  }
}
