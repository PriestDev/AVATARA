import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { sendTransactionalEmail } from "@/services/email";

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

export function hashVerificationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function sendVerificationEmail(userId: string) {
  const now = new Date();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashVerificationToken(token);
  const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);
  const cooldownBefore = new Date(now.getTime() - RESEND_COOLDOWN_MS);

  const request = await db.$transaction(async (tx) => {
    const reservation = await tx.user.updateMany({
      where: {
        id: userId,
        emailVerified: null,
        OR: [
          { verificationEmailRequestedAt: null },
          { verificationEmailRequestedAt: { lt: cooldownBefore } },
        ],
      },
      data: { verificationEmailRequestedAt: now },
    });
    if (reservation.count !== 1) return null;

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true, emailVerified: true },
    });
    if (!user || user.emailVerified) return null;

    await tx.verificationToken.upsert({
      where: { userId },
      create: { userId, tokenHash, expiresAt },
      update: { tokenHash, expiresAt },
    });
    return { email: user.email, name: user.name ?? "there" };
  });

  if (!request) return "skipped" as const;

  const appUrl = process.env.NEXTAUTH_URL || process.env.AVATARA_APP_URL || "http://localhost:3000";
  const actionUrl = new URL("/verify-email", appUrl);
  actionUrl.hash = `token=${token}`;

  await sendTransactionalEmail({
    to: request.email,
    name: request.name,
    subject: "Verify your Avatara email",
    heading: "Verify your email address",
    message: "Thanks for creating an Avatara account. Verify your email address to access the platform. This link expires in 24 hours.",
    actionUrl: actionUrl.href,
    actionText: "Verify email",
  });

  return "sent" as const;
}
