import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`ss:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({ characterId: z.string().min(1) }).safeParse(await req.json().catch(() => null)); if (!p.success) return fail("characterId required.");
  if (!(await db.character.findFirst({ where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] }, select: { id: true } }))) return fail("Character not found.", 404);
  const provider = process.env.APP_MODE === "mock" ? "mock" : (process.env.VOICE_PROVIDER || "resemble");
  const s = await db.avatarSession.create({ data: { userId, characterId: p.data.characterId, voiceSessions: { create: { provider } } }, select: { id: true } });
  return json({ id: s.id }, 201);
}
