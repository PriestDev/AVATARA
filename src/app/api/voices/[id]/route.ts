import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { deleteObject } from "@/services/r2";
import { deleteCartesiaVoice } from "@/services/cartesia";
export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  const voice = await db.voice.findFirst({ where: { id: params.id, userId }, include: { sampleAsset: true } });
  if (!voice) return fail("Not found.", 404);
  if (voice.provider === "cartesia" && voice.providerVoiceId) {
    try { await deleteCartesiaVoice(voice.providerVoiceId); }
    catch { return fail("Could not remove the voice clone from Cartesia.", 502); }
  }
  if (voice.sampleAsset) {
    try { await deleteObject(voice.sampleAsset.storageKey); }
    catch { return fail("Could not remove the stored voice sample.", 502); }
  }
  await db.voice.delete({ where: { id: voice.id } });
  if (voice.sampleAsset) await db.uploadedAsset.delete({ where: { id: voice.sampleAsset.id } });
  return json({ ok: true });
}
