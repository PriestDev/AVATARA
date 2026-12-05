import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
// POST = end session. Records duration, latency and usage.
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const p = z.object({
    avgLatencyMs: z.number().int().min(0).max(60_000).optional(),
    transcriptionLatencyMs: z.number().int().min(0).max(60_000).optional(),
    generationLatencyMs: z.number().int().min(0).max(60_000).optional(),
    endToEndLatencyMs: z.number().int().min(0).max(60_000).optional(),
    liveVoice: z.string().max(120).optional(),
  }).safeParse(await req.json().catch(() => ({}))); if (!p.success) return fail("Invalid input.");
  const s = await db.avatarSession.findFirst({ where: { id: params.id, userId, endedAt: null } }); if (!s) return fail("Active session not found.", 404);
  const duration = Math.max(0, Math.floor((Date.now() - s.startedAt.getTime()) / 1000)), now = new Date();
  await db.$transaction([
    db.avatarSession.update({ where: { id: s.id }, data: { endedAt: now, duration } }),
    db.voiceConversionSession.updateMany({
      where: { avatarSessionId: s.id },
      data: {
        endedAt: now,
        status: "ENDED",
        avgLatencyMs: p.data.avgLatencyMs,
        transcriptionLatencyMs: p.data.transcriptionLatencyMs,
        generationLatencyMs: p.data.generationLatencyMs,
        endToEndLatencyMs: p.data.endToEndLatencyMs,
        liveVoice: p.data.liveVoice,
      },
    }),
  ]);
  return json({ duration });
}
