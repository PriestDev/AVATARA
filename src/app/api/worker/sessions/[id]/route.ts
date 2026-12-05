import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { fail, json } from "@/lib/api";
// For the external media worker only (authenticated by WORKER_SECRET, not a user session).
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const secret = process.env.WORKER_SECRET, got = req.headers.get("x-worker-secret") ?? "";
  if (!secret || got.length !== secret.length || !timingSafeEqual(Buffer.from(got), Buffer.from(secret))) return fail("Unauthorized", 401);
  const s = await db.videoSession.findFirst({ where: { id: params.id, endedAt: null }, select: { echoToken: true, providerSessionId: true, voice: { select: { providerVoiceId: true } } } });
  return s?.echoToken ? json({ echoToken: s.echoToken, providerVoiceId: s.voice?.providerVoiceId ?? null }) : fail("Not found.", 404);
}
