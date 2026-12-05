import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`ss:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({
    characterId: z.string().min(1).optional(),
    voiceId: z.string().min(1).optional(),
    mode: z.enum(["IMAGE_ANIMATION", "VOICE_CLONING", "COMBINED_AVATAR"]).default("COMBINED_AVATAR"),
    language: z.enum(["en", "en-US", "en-GB", "en-NG"]).default("en"),
    endpointing: z.number().int().min(100).max(2000).default(500),
    keyterms: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
  }).safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid studio session.");
  if (p.data.mode !== "VOICE_CLONING" && !p.data.characterId) return fail("Select a character for image animation.");
  if (p.data.characterId && !(await db.character.findFirst({ where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] }, select: { id: true } }))) return fail("Character not found.", 404);
  if (p.data.mode !== "IMAGE_ANIMATION" && p.data.voiceId) {
    const voice = await db.voice.findFirst({ where: { id: p.data.voiceId, userId, status: "READY" }, select: { id: true, provider: true } });
    if (!voice) return fail("Select one of your ready voice clones.", 404);
  } else if (p.data.mode === "VOICE_CLONING" && process.env.APP_MODE !== "mock") {
    return fail("Select a ready voice clone.", 400);
  }
  const voiceProvider = p.data.mode === "IMAGE_ANIMATION" ? null : process.env.APP_MODE === "mock" ? "mock" : "deepgram-cartesia";
  const animationProvider = p.data.mode === "VOICE_CLONING" ? null : process.env.APP_MODE === "mock" ? "mock" : (process.env.ANIMATION_PROVIDER || null);
  const provider = voiceProvider ?? animationProvider ?? "none";
  const s = await db.avatarSession.create({
    data: {
      userId,
      characterId: p.data.characterId ?? null,
      mode: p.data.mode,
      voiceProvider,
      animationProvider,
      configuration: {
        voiceId: p.data.voiceId ?? null,
        language: p.data.language,
        endpointing: p.data.endpointing,
        keyterms: p.data.keyterms,
      },
      voiceSessions: {
        create: {
          provider,
          status: "CONNECTING",
          configuration: { mode: p.data.mode, language: p.data.language, endpointing: p.data.endpointing },
        },
      },
    },
    select: { id: true },
  });
  return json({ id: s.id }, 201);
}
