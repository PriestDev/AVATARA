import { z } from "zod";
import { fail, json, clientIp } from "@/lib/api";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { EmailDeliveryError } from "@/services/email";
import { sendVerificationEmail } from "@/services/email-verification";

const schema = z.object({ email: z.string().trim().email().max(190) });
const responseMessage = "If this address has an unverified account, a verification email will be sent.";

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Enter a valid email address.");
  const email = parsed.data.email.toLowerCase();

  if (!rateLimit(`verification-resend-ip:${clientIp(request)}`, 10, 60 * 60_000)) {
    return fail("Too many requests. Try again later.", 429);
  }

  const user = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    try {
      await sendVerificationEmail(user.id);
    } catch (error) {
      if (error instanceof EmailDeliveryError) {
        console.error("Verification email delivery failed", { provider: error.provider, kind: error.kind });
      } else {
        console.error("Verification email request failed");
      }
    }
  }
  return json({ message: responseMessage }, 202);
}
