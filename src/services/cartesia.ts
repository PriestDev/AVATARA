import { Cartesia, toFile } from "@cartesia/cartesia-js";
import type { TTSSSEEvent } from "@cartesia/cartesia-js/resources/tts";

function client() {
  const apiKey = process.env.CARTESIA_API_KEY;
  if (!apiKey) throw new Error("CARTESIA_NOT_CONFIGURED");
  return new Cartesia({ apiKey });
}

export async function testCartesia(): Promise<"ok" | "not_configured" | "failing"> {
  if (!process.env.CARTESIA_API_KEY) return "not_configured";
  try {
    await client().voices.list({ limit: 1 });
    return "ok";
  } catch {
    return "failing";
  }
}

export async function createCartesiaClone(opts: {
  name: string;
  language: "en";
  sample: Buffer;
  mimeType: string;
  fileName: string;
}) {
  const clip = await toFile(opts.sample, opts.fileName, { type: opts.mimeType });
  const result = await client().voices.clone({
    clip,
    name: opts.name,
    language: opts.language,
    description: "User-authorized Avatara voice clone",
  });
  return result.id;
}

export async function* generateCartesiaSpeech(opts: {
  text: string;
  providerVoiceId: string;
  language: "en";
  requestId: string;
}): AsyncGenerator<TTSSSEEvent> {
  const model = process.env.CARTESIA_TTS_MODEL || "sonic-3.6";
  const stream = await client().tts.generateSSE({
    model_id: model,
    transcript: opts.text,
    voice: { mode: "id", id: opts.providerVoiceId },
    language: opts.language,
    output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: 24000 },
    context_id: opts.requestId,
    add_timestamps: true,
  });
  for await (const event of stream) yield event;
}

export async function deleteCartesiaVoice(providerVoiceId: string) {
  await client().voices.delete(providerVoiceId);
}
