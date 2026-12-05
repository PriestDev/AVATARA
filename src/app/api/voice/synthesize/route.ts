import { z } from "zod";
import { db } from "@/lib/db";
import { fail, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { generateCartesiaSpeech } from "@/services/cartesia";

const schema = z.object({
  voiceId: z.string().min(1),
  text: z.string().min(1).max(1200),
  sequence: z.number().int().positive(),
  language: z.enum(["en"]).default("en"),
});

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`tts:${userId}`, 120, 60_000)) return fail("Too many speech requests.", 429);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid speech request.");
  const voice = await db.voice.findFirst({
    where: { id: parsed.data.voiceId, userId, status: "READY" },
    select: { provider: true, providerVoiceId: true, language: true },
  });
  if (!voice?.providerVoiceId) return fail("Ready voice clone not found.", 404);
  const providerVoiceId = voice.providerVoiceId;
  if (process.env.APP_MODE === "mock" || voice.provider === "mock") {
    return Response.json({ simulated: true, sequence: parsed.data.sequence });
  }
  if (voice.provider !== "cartesia") return fail("This voice is not a Cartesia clone.", 409);

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of generateCartesiaSpeech({
          text: parsed.data.text,
          providerVoiceId,
          language: parsed.data.language,
          requestId: `av-${userId}-${parsed.data.sequence}`,
        })) {
          controller.enqueue(encoder.encode(`${JSON.stringify({ ...event, sequence: parsed.data.sequence })}\n`));
        }
      } catch {
        controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", sequence: parsed.data.sequence, message: "Cartesia speech generation failed." })}\n`));
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
