import { z } from "zod";
import { db } from "@/lib/db";
import { fail, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { AiEngineError, convertVoiceFile, registerEngineVoice } from "@/lib/ai-engine";
import { downloadObject } from "@/services/r2";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const ALLOWED_AUDIO_TYPES = new Set([
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/webm",
  "audio/ogg",
]);
const formSchema = z.object({ voiceId: z.string().min(1).max(191) });

export async function POST(request: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`voice-convert:${userId}`, 5, 60_000)) return fail("Too many conversion requests.", 429);

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_AUDIO_BYTES * 2 + 1024 * 1024) return fail("Audio uploads exceed the 20 MB per-file limit.", 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("Invalid multipart audio upload.");
  }
  const parsed = formSchema.safeParse({ voiceId: form.get("voiceId") });
  const source = form.get("source");
  if (!parsed.success || !source || typeof source === "string") {
    return fail("A source audio file and voice profile are required.");
  }
  const sourceMime = source.type.split(";", 1)[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_TYPES.has(sourceMime)) return fail("Unsupported source audio type.");
  if (source.size < 1 || source.size > MAX_AUDIO_BYTES) return fail("Source audio must be between 1 byte and 20 MB.", 413);

  const voice = await db.voice.findFirst({
    where: { id: parsed.data.voiceId, OR: [{ userId }, { userId: null }] },
    select: { id: true, name: true, status: true, sampleUrl: true },
  });
  if (!voice || voice.status === "FAILED") return fail("Voice profile is unavailable.", 404);
  if (!voice.sampleUrl) return fail("This voice profile has no reference audio sample.", 409);

  const sampleAsset = await db.uploadedAsset.findFirst({
    where: { fileUrl: voice.sampleUrl, userId, type: "AUDIO" },
    select: { storageKey: true, fileName: true, mimeType: true, sizeBytes: true },
  });
  if (!sampleAsset) return fail("Reference audio must be an audio sample uploaded by your account.", 403);
  const referenceMime = sampleAsset.mimeType.split(";", 1)[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_TYPES.has(referenceMime)) return fail("Unsupported reference audio type.", 415);
  if (sampleAsset.sizeBytes < 1 || sampleAsset.sizeBytes > MAX_AUDIO_BYTES) {
    return fail("Reference audio must be between 1 byte and 20 MB.", 413);
  }

  try {
    const referenceBytes = await downloadObject(sampleAsset.storageKey, MAX_AUDIO_BYTES);
    const referenceBuffer = new ArrayBuffer(referenceBytes.byteLength);
    new Uint8Array(referenceBuffer).set(referenceBytes);
    await registerEngineVoice({
      id: voice.id,
      ownerId: userId,
      name: voice.name,
      status: voice.status,
      sample: {
        url: voice.sampleUrl,
        mimeType: sampleAsset.mimeType,
        sizeBytes: sampleAsset.sizeBytes,
      },
    });
    const output = await convertVoiceFile({
      voiceId: voice.id,
      ownerId: userId,
      source,
      reference: new Blob([referenceBuffer], { type: referenceMime }),
      referenceName: sampleAsset.fileName,
      referenceType: referenceMime,
    });
    console.info("Seed-VC WAV returned to Studio", {
      voiceId: voice.id,
      sourceBytes: source.size,
      outputBytes: output.byteLength,
    });
    return new Response(output, {
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store",
        "Content-Disposition": 'inline; filename="seedvc-converted.wav"',
      },
    });
  } catch (error) {
    if (error instanceof AiEngineError) return fail(error.message, error.status);
    if (error instanceof Error && error.message === "STORAGE_OBJECT_TOO_LARGE") {
      return fail("Reference audio exceeds the 20 MB limit.", 413);
    }
    console.error("Seed-VC Studio conversion failed", error);
    return fail("Could not process the selected audio.", 502);
  }
}
