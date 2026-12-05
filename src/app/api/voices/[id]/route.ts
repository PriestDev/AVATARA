import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const r = await db.voice.deleteMany({ where: { id: params.id, userId } });
  return r.count ? json({ ok: true }) : fail("Not found.", 404);
}
