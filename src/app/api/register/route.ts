import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { fail, json, clientIp } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { EmailDeliveryError } from "@/services/email";
import { sendVerificationEmail } from "@/services/email-verification";
const schema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(190),
  password: z.string().min(8).max(128),
});
const responseMessage = "If an account can be created for this address, verification instructions will arrive by email.";

export async function POST(req: Request) {
  if (!rateLimit(`register:${clientIp(req)}`, 5, 60 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter a name, valid email and password (min 8 characters).");
  try {
    const now = new Date();
    const passwordHash = await bcrypt.hash(p.data.password, 12);
    const u = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: p.data.name,
          email: p.data.email.toLowerCase(),
          passwordHash,
          settings: { create: {} },
        },
        select: { id: true },
      });
      await tx.usageWallet.create({
        data: { userId: created.id, trialSecondsRemaining: 30, trialGrantedAt: now },
      });
      await tx.usageLedgerEntry.create({
        data: {
          userId: created.id,
          kind: "TRIAL_GRANT",
          bucket: "TRIAL",
          seconds: 30,
          balanceAfter: 30,
          createdAt: now,
        },
      });
      return created;
    });
    try {
      await sendVerificationEmail(u.id);
    } catch (error) {
      if (error instanceof EmailDeliveryError) {
        console.error("Verification email delivery failed", { provider: error.provider, kind: error.kind });
      } else {
        console.error("Verification email request failed");
      }
    }
    return json({ message: responseMessage }, 202);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return json({ message: responseMessage }, 202);
    }
    console.error("register failed", e); return fail("Could not create account.", 500);
  }
}
