import { TOP_UP_PACKS } from "@/lib/top-up-packs";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { getNgnUsdRate, isNowPaymentsConfigured, ngnKoboForUsd } from "@/services/top-ups";

export async function GET() {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`top-up-quote:${userId}`, 20, 60_000)) {
    return fail("Too many quote requests. Please wait a moment.", 429);
  }
  let exchange: Awaited<ReturnType<typeof getNgnUsdRate>> | null = null;
  try {
    exchange = await getNgnUsdRate();
  } catch (error) {
    console.error("Top-up NGN quote request failed", error);
  }
  return json({
    packs: TOP_UP_PACKS.map((pack) => ({
      ...pack,
      amountNgnKobo: exchange ? ngnKoboForUsd(pack.usdCents, exchange.rate) : null,
    })),
    ngnPerUsd: exchange?.rate ?? null,
    rateUpdatedAt: exchange?.updatedAt ?? null,
    providers: {
      paystack: Boolean(process.env.PAYSTACK_SECRET_KEY && exchange),
      nowpayments: isNowPaymentsConfigured(),
    },
  });
}
