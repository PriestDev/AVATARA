import { z } from "zod";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { presignPut } from "@/services/r2";
const RULES = { IMAGE: { max: 5e6, mimes: { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } }, AUDIO: { max: 20e6, mimes: { "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/mp4;codecs=mp4a.40.2": "m4a", "audio/webm": "webm", "audio/webm;codecs=opus": "webm", "audio/ogg": "ogg", "audio/ogg;codecs=opus": "ogg" } } } as const;
const schema = z.object({ type: z.enum(["IMAGE", "AUDIO"]), fileName: z.string().min(1).max(255), mimeType: z.string(), size: z.number().int().positive() });
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`up:${userId}`, 30, 60_000)) return fail("Too many uploads.", 429);
  const p = schema.safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid upload request.");
  const rule = RULES[p.data.type]; const ext = (rule.mimes as Record<string, string>)[p.data.mimeType];
  if (!ext) return fail("Unsupported file type."); if (p.data.size > rule.max) return fail(`File too large (max ${rule.max / 1e6} MB).`);
  const key = `${userId}/${randomUUID()}.${ext}`;
  try {
    const { uploadUrl, fileUrl } = await presignPut(key, p.data.mimeType, p.data.size);
    const storedUrl = p.data.type === "IMAGE" ? fileUrl : null;
    const a = await db.uploadedAsset.create({ data: { userId, type: p.data.type, fileName: p.data.fileName, storageKey: key, fileUrl: storedUrl, mimeType: p.data.mimeType, sizeBytes: p.data.size } });
    return json({ assetId: a.id, uploadUrl, ...(storedUrl ? { fileUrl: storedUrl } : {}) }); // audio samples stay private
  } catch (e) { return e instanceof Error && e.message === "STORAGE_NOT_CONFIGURED" ? fail("Storage is not configured.", 503) : fail("Could not prepare upload.", 500); }
}
