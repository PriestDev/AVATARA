import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { verifyAndCompletePaystackTopUp } from "@/services/top-ups";

export async function GET(
  _request: Request,
  { params }: { params: { reference: string } },
) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!/^avt_[a-f\d]{32}$/i.test(params.reference)) return fail("Top-up not found.", 404);
  if (!rateLimit(`top-up-status:${userId}`, 30, 60_000)) {
    return fail("Too many status checks. Please wait a moment.", 429);
  }

  try {
    const topUp = await db.usageTopUp.findFirst({
      where: { reference: params.reference, userId },
      select: { reference: true, provider: true, status: true, purchasedSeconds: true },
    });
    if (!topUp) return fail("Top-up not found.", 404);

    if (topUp.provider === "PAYSTACK" && topUp.status === "PENDING") {
      await verifyAndCompletePaystackTopUp(topUp.reference);
    }
    const current = await db.usageTopUp.findUniqueOrThrow({
      where: { reference: topUp.reference },
      select: { status: true, purchasedSeconds: true },
    });
    return json(current);
  } catch (error) {
    console.error("Top-up status check failed", { reference: params.reference, error });
    return fail("Could not verify this payment yet. Please try again.", 502);
  }
}
