import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { ownsAsset } from "@/lib/ownership";
const schema = z.object({ name: z.string().trim().min(1).max(80).optional(), description: z.string().trim().max(500).nullable().optional(), imageUrl: z.string().url().max(1024).nullable().optional(), defaultVoiceId: z.string().min(1).nullable().optional() });
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const p = schema.safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid input.");
  if (!(await ownsAsset(userId, p.data.imageUrl))) return fail("Image must be one of your uploads.", 403);
  if (p.data.defaultVoiceId && !(await db.voice.findFirst({ where: { id: p.data.defaultVoiceId, userId, status: "READY" }, select: { id: true } }))) return fail("Voice must be one of your ready clones.", 403);
  const r = await db.character.updateMany({ where: { id: params.id, userId }, data: p.data }); // userId in where = ownership
  return r.count ? json(await db.character.findUnique({ where: { id: params.id } })) : fail("Not found.", 404);
}
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  try { const r = await db.character.deleteMany({ where: { id: params.id, userId } }); return r.count ? json({ ok: true }) : fail("Not found.", 404); }
  catch { return fail("This character is used by past sessions and can't be deleted.", 409); }
}
