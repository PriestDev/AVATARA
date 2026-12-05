import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`ss:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({
    mode: z.enum(["IMAGE_ANIMATION", "VOICE_CHANGER", "COMBINED"]).default("COMBINED"),
    characterId: z.string().min(1).optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid studio mode.");
  const needsImage = p.data.mode !== "VOICE_CHANGER";
  if (needsImage && !p.data.characterId) return fail("Select a portrait for this studio mode.");
  const character = p.data.characterId
    ? await db.character.findFirst({
      where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] },
      select: { id: true, imageUrl: true },
    })
    : null;
  if (p.data.characterId && !character) return fail("Character not found.", 404);
  if (needsImage && !character?.imageUrl) return fail("The selected character has no portrait image.", 400);
  const usesAnimation = p.data.mode !== "VOICE_CHANGER";
  const usesVoice = p.data.mode !== "IMAGE_ANIMATION";
  const provider = process.env.AI_ENGINE_MODE === "mock" ? "python-engine" : (process.env.VOICE_PROVIDER || "python-engine");
  const session = await db.avatarSession.create({
    data: {
      userId,
      characterId: character?.id ?? null,
      mode: p.data.mode,
      animationStatus: usesAnimation ? "STARTING" : "IDLE",
      voiceStatus: usesVoice ? "STARTING" : "IDLE",
      voiceSessions: usesVoice ? { create: { provider } } : undefined,
    },
    select: { id: true, mode: true, animationStatus: true, voiceStatus: true },
  });
  return json(session, 201);
}
