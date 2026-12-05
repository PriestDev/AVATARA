import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
export async function POST(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const s = await db.videoSession.findFirst({ where: { id: params.id, userId, endedAt: null } }); if (!s) return fail("Active session not found.", 404);
  const duration = Math.max(0, Math.floor((Date.now() - s.startedAt.getTime()) / 1000));
  await db.$transaction([
    db.videoSession.update({ where: { id: s.id }, data: { status: "ENDED", endedAt: new Date(), duration, echoToken: null } }),
    db.sessionUsage.create({ data: { sessionId: s.id, userId, kind: "call", seconds: duration } }),
  ]);
  return json({ duration });
}
