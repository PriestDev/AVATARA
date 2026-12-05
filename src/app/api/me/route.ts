import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
export async function GET() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const [user, secs, sessions, characters] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true } }),
    db.sessionUsage.aggregate({ where: { userId }, _sum: { seconds: true } }),
    db.videoSession.count({ where: { userId } }), db.character.count({ where: { userId } }),
  ]);
  return user ? json({ ...user, usage: { minutes: Math.round((secs._sum.seconds ?? 0) / 60), sessions, characters } }) : fail("Not found.", 404);
}
