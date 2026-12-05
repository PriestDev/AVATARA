import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { createAnimationSession } from "@/services/animation";
import { presignGet } from "@/services/r2";

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`anim:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({
    studioSessionId: z.string().min(1),
    characterId: z.string().min(1).optional(),
    inputMode: z.enum(["microphone", "audio", "script", "generated"]).default("microphone"),
    audioAssetId: z.string().min(1).optional(),
    script: z.string().max(5000).optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid animation request.");
  const session = await db.avatarSession.findFirst({
    where: { id: p.data.studioSessionId, userId, endedAt: null },
    select: { id: true, mode: true, characterId: true },
  });
  if (!session) return fail("Session not found.", 404);
  if (session.mode === "VOICE_CLONING") return fail("This session does not include image animation.", 409);
  const characterId = p.data.characterId ?? session.characterId;
  if (!characterId) return fail("Select a portrait for image animation.");
  const [character, audioAsset] = await Promise.all([
    db.character.findFirst({ where: { id: characterId, OR: [{ userId }, { isPublic: true }] } }),
    p.data.audioAssetId ? db.uploadedAsset.findFirst({ where: { id: p.data.audioAssetId, userId, type: "AUDIO" } }) : null,
  ]);
  if (!character) return fail("Character not found.", 404);
  if (p.data.inputMode === "audio" && !audioAsset) return fail("Select an uploaded audio sample.", 400);
  if (p.data.inputMode !== "audio" && p.data.audioAssetId) return fail("Audio sample is not valid for this animation mode.", 400);
  if (p.data.inputMode === "script" && !p.data.script?.trim()) return fail("Enter a script for animation.");
  if (p.data.inputMode !== "script" && p.data.script) return fail("Script is not valid for this animation mode.", 400);
  let audioUrl: string | undefined;
  try { audioUrl = audioAsset ? await presignGet(audioAsset.storageKey) : undefined; }
  catch { return fail("Private audio storage is not available.", 503); }
  if (!character.imageUrl) return json({ provider: "none", simulated: false, message: "The character has no portrait image." });
  try {
    const result = await createAnimationSession({
      portraitUrl: character.imageUrl,
      characterId: character.id,
      studioSessionId: session.id,
      inputMode: p.data.inputMode,
      audioUrl,
      script: p.data.script,
    });
    if (result.sessionId) {
      await db.avatarSession.update({
        where: { id: session.id },
        data: { animationWorkerSessionId: result.sessionId, animationProvider: result.provider },
      });
    }
    return json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "ANIMATION_WORKER_REQUEST_FAILED" || message === "ANIMATION_WORKER_NO_STREAM") {
      return fail("The animation worker did not provide a usable video stream.", 502);
    }
    return fail("Portrait animation is not configured.", 503);
  }
}
