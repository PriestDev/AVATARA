import { DeepgramClient } from "@deepgram/sdk";

export async function createDeepgramTicket() {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) throw new Error("DEEPGRAM_NOT_CONFIGURED");
  return new DeepgramClient({ apiKey }).auth.v1.tokens.grant({ ttl_seconds: 60 });
}

export async function testDeepgram(): Promise<"ok" | "not_configured" | "failing"> {
  if (!process.env.DEEPGRAM_API_KEY) return "not_configured";
  try {
    const token = await createDeepgramTicket();
    return token.access_token ? "ok" : "failing";
  } catch {
    return "failing";
  }
}
