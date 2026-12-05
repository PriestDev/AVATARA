import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { DidError, createEchoSession } from "@/services/did";
const schema = z.object({ characterId: z.string().min(1), voiceId: z.string().min(1).optional() });
export async function GET() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  return json(await db.videoSession.findMany({ where: { userId }, orderBy: { startedAt: "desc" }, take: 50, select: { id: true, status: true, startedAt: true, endedAt: true, duration: true, character: { select: { name: true } }, voice: { select: { name: true } } } }));
}
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`sess:${userId}`, 10, 60_000)) return fail("Too many requests.", 429);
  const p = schema.safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid input.");
  const character = await db.character.findFirst({ where: { id: p.data.characterId, OR: [{ userId }, { isPublic: true }] } });
  if (!character) return fail("Character not found.", 404);
  if (p.data.voiceId && !(await db.voice.findFirst({ where: { id: p.data.voiceId, OR: [{ userId }, { userId: null }] } }))) return fail("Voice not found.", 404);
  try {
    const d = await createEchoSession();
    const s = await db.videoSession.create({ data: { userId, characterId: character.id, voiceId: p.data.voiceId, providerSessionId: d.id, echoToken: d.echo_token, status: "CONNECTING" } });
    // Only frontend credentials leave the server. echo_token stays in MySQL for the media worker.
    return json({ sessionId: s.id, url: d.session_url, token: d.session_token, pipeline: process.env.VOICE_PROVIDER ? "worker_required" : "voice_provider_pending" }, 201);
  } catch (e) {
    if (e instanceof DidError) return fail(e.code === "DID_NOT_CONFIGURED" ? "D-ID is not configured." : "D-ID rejected the session request.", e.status);
    console.error("session create failed", e); return fail("Could not create session.", 500);
  }
}
