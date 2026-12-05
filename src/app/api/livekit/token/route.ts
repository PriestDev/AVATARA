import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { createRoomToken } from "@/services/livekit";
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`lk:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  const p = z.object({ sessionId: z.string().min(1) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("sessionId required.");
  const s = await db.videoSession.findFirst({ where: { id: p.data.sessionId, userId } }); // ownership check
  if (!s) return fail("Session not found.", 404);
  try { return json(await createRoomToken(userId, `session-${s.id}`)); }
  catch (e) { return e instanceof Error && e.message === "LIVEKIT_NOT_CONFIGURED" ? fail("LiveKit is not configured.", 503) : fail("Could not create token.", 500); }
}
