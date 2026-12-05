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
  }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid animation request.");
  const [session, character] = await Promise.all([
    db.avatarSession.findFirst({ where: { id: p.data.studioSessionId, userId, endedAt: null } }),
    db.character.findFirst({ where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] } }),
  ]);
  if (!session || !character) return fail("Session or character not found.", 404);
  if (!character.imageUrl) return json({ provider: "none", simulated: false, message: "The character has no portrait image." });
  try {
    return json(await createAnimationSession({
      portraitUrl: character.imageUrl,
      characterId: character.id,
      studioSessionId: session.id,
    }));
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (message === "ANIMATION_WORKER_REQUEST_FAILED" || message === "ANIMATION_WORKER_NO_STREAM") {
      return fail("The animation worker did not provide a usable video stream.", 502);
    }
    return fail("Portrait animation is not configured.", 503);
  }
}
