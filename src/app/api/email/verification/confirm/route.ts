import { createHash } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { json } from "@/lib/api";

const schema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "This verification link is invalid or has already been used.", code: "invalid" }, 400);

  const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
  const now = new Date();
  const existing = await db.verificationToken.findUnique({
    where: { tokenHash },
    select: { id: true, expiresAt: true },
  });
  if (!existing) return json({ error: "This verification link is invalid or has already been used.", code: "invalid" }, 400);
  if (existing.expiresAt <= now) {
    await db.verificationToken.deleteMany({ where: { id: existing.id, tokenHash } });
    return json({ error: "This verification link has expired. Request a new one below.", code: "expired" }, 400);
  }

  const result = await db.$transaction(async (tx) => {
    const token = await tx.verificationToken.findUnique({ where: { tokenHash } });
    if (!token) return "invalid" as const;
    if (token.expiresAt <= now) {
      await tx.verificationToken.deleteMany({ where: { id: token.id, tokenHash } });
      return "expired" as const;
    }

    const updated = await tx.user.updateMany({
      where: { id: token.userId, emailVerified: null },
      data: { emailVerified: now },
    });
    await tx.verificationToken.deleteMany({ where: { id: token.id, tokenHash } });
    return updated.count === 1 ? "verified" as const : "invalid" as const;
  });

  if (result === "expired") return json({ error: "This verification link has expired. Request a new one below.", code: "expired" }, 400);
  if (result !== "verified") return json({ error: "This verification link is invalid or has already been used.", code: "invalid" }, 400);
  return json({ verified: true });
}
