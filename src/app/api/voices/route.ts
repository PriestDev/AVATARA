import { randomUUID } from "crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { readObject } from "@/services/r2";
import { createCartesiaClone } from "@/services/cartesia";
const schema = z.object({
  name: z.string().trim().min(1).max(80),
  sampleAssetId: z.string().min(1).optional(),
  sampleUrl: z.string().url().max(1024).optional(),
  language: z.enum(["en"]).default("en"),
  consent: z.literal(true),
});
export async function GET() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  return json(await db.voice.findMany({
    where: { OR: [{ userId }, { userId: null }] },
    orderBy: { createdAt: "desc" },
    select: { id: true, userId: true, name: true, provider: true, language: true, status: true, createdAt: true },
  }));
}
export async function POST(req: Request) {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`clone:${userId}`, 5, 60_000)) return fail("Too many voice clone requests.", 429);
  const p = schema.safeParse(await req.json().catch(() => null)); if (!p.success) return fail("Invalid input. You must confirm you have rights to this voice.");
  const asset = p.data.sampleAssetId
    ? await db.uploadedAsset.findFirst({ where: { id: p.data.sampleAssetId, userId, type: "AUDIO" } })
    : null;
  if (p.data.sampleAssetId && !asset) return fail("Voice sample must be one of your private audio uploads.", 403);
  if (p.data.sampleUrl) return fail("Public sample URLs are no longer accepted. Upload a private voice sample.");
  if (process.env.APP_MODE !== "mock" && !asset) return fail("Upload a voice sample before creating a clone.");

  if (process.env.APP_MODE === "mock") {
    const voice = await db.voice.create({
      data: {
        name: p.data.name,
        userId,
        language: p.data.language,
        provider: "mock",
        providerVoiceId: `mock-${randomUUID()}`,
        sampleAssetId: asset?.id,
        status: "READY",
        consentAt: new Date(),
      },
      select: { id: true, userId: true, name: true, provider: true, language: true, status: true, createdAt: true },
    });
    return json(voice, 201);
  }
  if (!asset) return fail("Voice sample is unavailable.", 400);
  try {
    const sample = await readObject(asset.storageKey);
    const providerVoiceId = await createCartesiaClone({
      name: p.data.name,
      language: p.data.language,
      sample,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
    });
    const voice = await db.voice.create({
      data: {
        name: p.data.name,
        userId,
        language: p.data.language,
        provider: "cartesia",
        providerVoiceId,
        sampleAssetId: asset.id,
        status: "READY",
        consentAt: new Date(),
      },
      select: { id: true, userId: true, name: true, provider: true, language: true, status: true, createdAt: true },
    });
    return json(voice, 201);
  } catch (e) {
    const notConfigured = e instanceof Error && e.message === "CARTESIA_NOT_CONFIGURED";
    return fail(notConfigured ? "Cartesia is not configured." : "Cartesia could not create the voice clone.", notConfigured ? 503 : 502);
  }
}
