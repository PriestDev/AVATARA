import { z } from "zod";
import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
import { createDeepgramTicket } from "@/services/deepgram";

const requestSchema = z.object({
  language: z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).default("en"),
  endpointing: z.number().int().min(100).max(2000).default(500),
  keyterms: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
});

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`dg:${userId}`, 30, 60_000)) return fail("Too many transcription sessions.", 429);
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid transcription settings.");
  if (process.env.APP_MODE === "mock") return json({ provider: "mock", simulated: true });

  try {
    const token = await createDeepgramTicket();

    return json({
      provider: "deepgram",
      temporaryKey: token.access_token,
      websocketUrl: "wss://api.deepgram.com/v1/listen",
      language: parsed.data.language,
      endpointing: parsed.data.endpointing,
      keyterms: parsed.data.keyterms,
    });
  } catch {
    return process.env.DEEPGRAM_API_KEY ? fail("Could not connect to Deepgram.", 502) : fail("Deepgram is not configured.", 503);
  }
}
