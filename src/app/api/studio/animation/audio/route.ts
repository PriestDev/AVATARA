import { db } from "@/lib/db";
import { fail, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`anim-audio:${userId}`, 900, 60_000)) return fail("Animation audio rate limit exceeded.", 429);

  const sessionId = req.headers.get("x-studio-session-id");
  const sequence = req.headers.get("x-audio-sequence");
  const playbackAt = req.headers.get("x-playback-at");
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (!sessionId || !sequence || !/^\d+$/.test(sequence) || !playbackAt || !Number.isFinite(Number(playbackAt))) {
    return fail("Invalid animation audio metadata.");
  }
  if (contentLength < 1 || contentLength > 32_768) return fail("Animation audio chunk is too large.");
  const session = await db.avatarSession.findFirst({
    where: { id: sessionId, userId, endedAt: null },
    select: { mode: true, animationWorkerSessionId: true },
  });
  if (!session || session.mode === "VOICE_CHANGER") return fail("Animation session not found.", 404);
  if (process.env.APP_MODE === "mock") return new Response(null, { status: 204 });
  const base = process.env.ANIMATION_WORKER_URL?.replace(/\/$/, "");
  const token = process.env.ANIMATION_WORKER_TOKEN;
  if (!base || !token || !session.animationWorkerSessionId) return fail("Animation worker session is unavailable.", 503);
  const audio = await req.arrayBuffer();
  if (audio.byteLength < 1 || audio.byteLength > 32_768) return fail("Animation audio chunk is too large.");
  const upstream = await fetch(`${base}/sessions/${encodeURIComponent(session.animationWorkerSessionId)}/audio`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": req.headers.get("content-type") ?? "application/octet-stream",
      "X-Audio-Sequence": sequence,
      "X-Playback-At": playbackAt,
    },
    body: audio,
    cache: "no-store",
  }).catch(() => null);
  if (!upstream?.ok) return fail("Could not forward synchronized audio to the animation worker.", 502);
  return new Response(null, { status: 204 });
}
