import { z } from "zod";
import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { AiEngineError, createVoiceStreamTicket, registerEngineVoice } from "@/lib/ai-engine";

const schema = z.object({
  studioSessionId: z.string().min(1).max(191),
  voiceId: z.string().min(1).max(191),
});

export async function GET() {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  return json({ mode: process.env.AI_ENGINE_MODE === "mock" ? "mock" : "unavailable" });
}

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`engine-ticket:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  if (process.env.AI_ENGINE_MODE !== "mock") {
    return fail("The Python voice engine is not configured for a supported provider.", 503);
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("A studio session and voice profile are required.");

  const session = await db.avatarSession.findFirst({
    where: { id: parsed.data.studioSessionId, userId, endedAt: null },
    select: { id: true, mode: true, voiceStatus: true },
  });
  if (!session) return fail("Active studio session not found.", 404);
  if (session.mode === "IMAGE_ANIMATION") return fail("Voice conversion is not part of this studio session.", 409);
  if (session.voiceStatus !== "STARTING") return fail("Voice conversion is not available in this session.", 409);

  const mockVoice = process.env.AI_ENGINE_MODE === "mock" && parsed.data.voiceId === "mock-simulated";
  const voice = mockVoice
    ? null
    : await db.voice.findFirst({
      where: {
        id: parsed.data.voiceId,
        OR: [{ userId }, { userId: null }],
      },
      select: { id: true, name: true, status: true, sampleUrl: true },
    });
  if (!mockVoice && !voice) return fail("Voice profile not found or not available to this account.", 404);
  if (voice?.status === "FAILED") return fail("This voice profile is unavailable.", 409);

  try {
    if (voice) {
      const sampleAsset = voice.sampleUrl
        ? await db.uploadedAsset.findFirst({
          where: { fileUrl: voice.sampleUrl, userId },
          select: { fileUrl: true, mimeType: true, sizeBytes: true },
        })
        : null;
      const sample = typeof sampleAsset?.fileUrl === "string" && sampleAsset.fileUrl.length
        ? { url: sampleAsset.fileUrl, mimeType: sampleAsset.mimeType, sizeBytes: sampleAsset.sizeBytes }
        : undefined;
      await registerEngineVoice({
        id: voice.id,
        ownerId: userId,
        name: voice.name,
        status: voice.status,
        ...(sample ? { sample } : {}),
      });
    } else {
      await registerEngineVoice({
        id: "mock-simulated",
        ownerId: userId,
        name: "Simulated test tone",
        status: "READY",
      });
    }

    const updated = await db.$transaction([
      db.avatarSession.updateMany({
        where: { id: session.id, userId, endedAt: null, voiceStatus: "STARTING" },
        data: { voiceStatus: "ACTIVE" },
      }),
      db.voiceConversionSession.updateMany({
        where: { avatarSessionId: session.id, endedAt: null },
        data: { provider: "python-engine", liveVoice: parsed.data.voiceId, startedAt: new Date() },
      })
    ]);
    if (updated[0].count !== 1 || updated[1].count !== 1) return fail("Voice conversion session is unavailable.", 409);
    const ticket = createVoiceStreamTicket({
      userId,
      voiceId: parsed.data.voiceId,
      studioSessionId: session.id,
    });
    const response = json({
      ...ticket,
      protocol: "avatara.voice.v1",
      expiresIn: 60,
      voiceId: parsed.data.voiceId,
      simulated: true,
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    if (error instanceof AiEngineError) return fail(error.message, error.status);
    console.error("AI engine ticket creation failed", error);
    return fail("Could not prepare an AI engine session.", 500);
  }
}
