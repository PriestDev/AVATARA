import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { deleteObject } from "@/services/r2";
import { presignGet } from "@/services/r2";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const a = await db.uploadedAsset.findFirst({ where: { id: params.id, userId, type: "AUDIO" }, select: { storageKey: true } });
  if (!a) return fail("Not found.", 404);
  try { return json({ url: await presignGet(a.storageKey) }); }
  catch { return fail("Could not access the stored sample.", 502); }
}
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const a = await db.uploadedAsset.findFirst({ where: { id: params.id, userId } }); if (!a) return fail("Not found.", 404);
  try { await deleteObject(a.storageKey); } catch { return fail("Could not delete the stored file.", 502); }
  await db.uploadedAsset.delete({ where: { id: a.id } }); return json({ ok: true });
}
