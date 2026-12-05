import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { createAnimationSession } from "@/services/animation";

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`anim:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({
    studioSessionId: z.string().min(1),
    characterId: z.string().min(1),
    cameraOfferSdp: z.string().min(1).max(200_000).optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid animation request.");
  const [session, character] = await Promise.all([
    db.avatarSession.findFirst({
      where: { id: p.data.studioSessionId, userId, endedAt: null },
      select: { id: true, mode: true, characterId: true, animationStatus: true },
    }),
    db.character.findFirst({ where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] } }),
  ]);
  if (!session || !character) return fail("Session or character not found.", 404);
  if (session.mode === "VOICE_CHANGER" || session.characterId !== character.id) return fail("Portrait is not part of this animation session.", 409);
  if (session.animationStatus === "ACTIVE" || session.animationStatus === "SIMULATED") return fail("Animation is already running.", 409);
  if (!character.imageUrl) return fail("The selected character has no portrait image.", 400);
  try {
    const result = await createAnimationSession({
      portraitUrl: character.imageUrl,
      characterId: character.id,
      studioSessionId: session.id,
      cameraOfferSdp: p.data.cameraOfferSdp,
    });
    await db.avatarSession.update({
      where: { id: session.id },
      data: {
        animationStatus: result.simulated ? "SIMULATED" : "ACTIVE",
        animationProvider: result.provider,
        animationWorkerSessionId: result.sessionId,
        videoStartedAt: result.simulated ? null : new Date(),
      },
    });
    return json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    await db.avatarSession.update({ where: { id: session.id }, data: { animationStatus: "FAILED" } });
    if (message === "ANIMATION_WORKER_REQUEST_FAILED" || message === "ANIMATION_WORKER_NO_WEBRTC_ANSWER") {
      return fail("The animation worker did not provide a usable video stream.", 502);
    }
    if (message === "ANIMATION_CAMERA_OFFER_REQUIRED") return fail("Camera WebRTC negotiation is required for portrait animation.", 400);
    return fail("Portrait animation is not configured.", 503);
  }
}
