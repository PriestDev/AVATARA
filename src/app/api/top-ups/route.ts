import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { getTopUpPack } from "@/lib/top-up-packs";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import {
  createNowPaymentsInvoice,
  createPaystackCheckout,
  getNgnUsdRate,
  isNowPaymentsConfigured,
  ngnKoboForUsd,
} from "@/services/top-ups";

const requestSchema = z.object({
  packId: z.string().min(1).max(32),
  provider: z.enum(["PAYSTACK", "NOWPAYMENTS"]),
});

export async function POST(request: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`top-up:${userId}`, 5, 5 * 60_000)) {
    return fail("Too many checkout attempts. Please wait a few minutes.", 429);
  }

  const input = requestSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return fail("Select a valid time pack and payment method.");
  const pack = getTopUpPack(input.data.packId);
  if (!pack) return fail("Select a valid time pack.");

  let user: { email: string } | null;
  try {
    user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  } catch (error) {
    console.error("Could not load top-up account", error);
    return fail("Could not start checkout. Please try again later.", 500);
  }
  if (!user) return fail("Account not found.", 404);

  let amountNgnKobo: number | null = null;
  let exchangeRate: string | null = null;
  if (input.data.provider === "PAYSTACK") {
    if (!process.env.PAYSTACK_SECRET_KEY) return fail("Paystack is not configured on the server.", 503);
    try {
      const exchange = await getNgnUsdRate();
      amountNgnKobo = ngnKoboForUsd(pack.usdCents, exchange.rate);
      exchangeRate = exchange.rate.toFixed(8);
    } catch (error) {
      console.error("Could not price Paystack top-up", error);
      return fail("Could not retrieve the current USD/NGN exchange rate. Please try again later.", 503);
    }
  } else if (!isNowPaymentsConfigured()) {
    return fail("NOWPayments requires server credentials and a publicly reachable HTTPS NEXTAUTH_URL.", 503);
  }

  const reference = `avt_${randomUUID().replace(/-/g, "")}`;
  let topUp: { id: string };
  try {
    topUp = await db.usageTopUp.create({
      data: {
        reference,
        userId,
        provider: input.data.provider,
        packId: pack.id,
        usdCents: pack.usdCents,
        purchasedSeconds: pack.seconds,
        amountNgnKobo,
        exchangeRate,
      },
      select: { id: true },
    });
  } catch (error) {
    console.error("Could not create top-up record", { userId, provider: input.data.provider, error });
    return fail("Could not save your checkout. Please try again later.", 500);
  }

  try {
    let checkoutUrl: string;
    let providerTransactionId: string;
    if (input.data.provider === "PAYSTACK") {
      if (amountNgnKobo === null) throw new Error("Could not calculate the NGN price.");
      checkoutUrl = await createPaystackCheckout({
        reference,
        email: user.email,
        amountNgnKobo,
      });
      providerTransactionId = reference;
    } else {
      const invoice = await createNowPaymentsInvoice({
        reference,
        usdCents: pack.usdCents,
        packLabel: pack.label,
      });
      checkoutUrl = invoice.checkoutUrl;
      providerTransactionId = invoice.invoiceId;
    }

    await db.usageTopUp.update({
      where: { id: topUp.id },
      data: {
        providerTransactionId,
        checkoutUrl,
      },
    });
    return json({ reference, checkoutUrl }, 201);
  } catch (error) {
    await db.usageTopUp.updateMany({
      where: { id: topUp.id, status: "PENDING" },
      data: { status: "FAILED" },
    }).catch((updateError: unknown) => {
      console.error("Could not mark failed top-up", {
        reference,
        error: updateError instanceof Error ? updateError.message : "Unknown error",
      });
    });
    console.error("Top-up checkout initialization failed", { provider: input.data.provider, reference, error });
    const message = error instanceof Error ? error.message : "";
    const configurationError = message.includes("not configured") || message.includes("NEXTAUTH_URL");
    return fail(configurationError
      ? message
      : "Could not start checkout. Please try again later.", configurationError ? 503 : 502);
  }
}
