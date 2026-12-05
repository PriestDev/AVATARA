import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { fail, json, clientIp } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
const schema = z.object({ name: z.string().trim().min(1).max(80).optional(), email: z.string().email().max(190), password: z.string().min(8).max(128) });
export async function POST(req: Request) {
  if (!rateLimit(`register:${clientIp(req)}`, 5, 60 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid name, email or password (min 8 characters).");
  try {
    const u = await db.user.create({ data: { name: p.data.name, email: p.data.email.toLowerCase(), passwordHash: await bcrypt.hash(p.data.password, 12), settings: { create: {} } }, select: { id: true } });
    return json({ id: u.id }, 201);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("An account with this email already exists.", 409);
    console.error("register failed", e); return fail("Could not create account.", 500);
  }
}
