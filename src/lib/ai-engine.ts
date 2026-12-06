import { createHmac, randomUUID } from "crypto";

const ISSUER = "avatara-next";
const AUDIENCE = "avatara-ai-engine";
export const AI_ENGINE_WS_PROTOCOL = "avatara.voice.v1";

export class AiEngineError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

function requiredSecret(name: "AI_ENGINE_INTERNAL_TOKEN" | "AI_ENGINE_SESSION_SECRET") {
  const value = process.env[name];
  if (!value || value.length < 32) throw new AiEngineError(`${name} must be configured with at least 32 characters.`, 503);
  return value;
}

function apiBaseUrl() {
  const raw = process.env.AI_ENGINE_URL;
  if (!raw) throw new AiEngineError("AI_ENGINE_URL is not configured.", 503);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AiEngineError("AI_ENGINE_URL is invalid.", 503);
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new AiEngineError("AI_ENGINE_URL must be an HTTP(S) service URL without credentials.", 503);
  }
  return url.toString().replace(/\/$/, "");
}

export async function registerEngineVoice(voice: {
  id: string;
  ownerId: string;
  name: string;
  status: "PENDING" | "READY" | "FAILED";
  sample?: { url: string; mimeType: string; sizeBytes: number };
}) {
  const endpoint = `${apiBaseUrl()}/api/voices/enroll`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredSecret("AI_ENGINE_INTERNAL_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      voice_id: voice.id,
      owner_id: voice.ownerId,
      name: voice.name,
      status: voice.status,
      ...(voice.sample ? {
        sample_url: voice.sample.url,
        mime_type: voice.sample.mimeType,
        size_bytes: voice.sample.sizeBytes,
      } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (!response) throw new AiEngineError("Could not reach the Python AI engine.", 502);
  if (!response.ok) throw new AiEngineError("The Python AI engine rejected voice registration.", 502);
}

export async function convertVoiceFile(input: {
  voiceId: string;
  ownerId: string;
  source: File;
  reference: Blob;
  referenceName: string;
  referenceType: string;
}) {
  const endpoint = `${apiBaseUrl()}/api/voice/convert`;
  const form = new FormData();
  form.set("voice_id", input.voiceId);
  form.set("owner_id", input.ownerId);
  form.set("source", input.source, input.source.name);
  form.set("reference", input.reference, input.referenceName);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requiredSecret("AI_ENGINE_INTERNAL_TOKEN")}`,
    },
    body: form,
    cache: "no-store",
    signal: AbortSignal.timeout(180_000),
  }).catch(() => null);
  if (!response) throw new AiEngineError("Could not reach the Python AI engine.", 502);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const status = [400, 413, 415, 422, 503].includes(response.status) ? response.status : 502;
    throw new AiEngineError(
      (data as { detail?: string }).detail ?? "Seed-VC audio conversion failed.",
      status,
    );
  }
  if (response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "audio/wav") {
    throw new AiEngineError("The Python AI engine returned an unexpected audio format.", 502);
  }
  const output = new Uint8Array(await response.arrayBuffer());
  if (output.byteLength < 12 || String.fromCharCode(...output.slice(0, 4)) !== "RIFF"
    || String.fromCharCode(...output.slice(8, 12)) !== "WAVE") {
    throw new AiEngineError("The Python AI engine returned an invalid WAV file.", 502);
  }
  return output;
}

export function createVoiceStreamTicket(input: {
  userId: string;
  voiceId: string;
  studioSessionId: string;
}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: ISSUER,
    aud: AUDIENCE,
    sub: input.userId,
    voice_id: input.voiceId,
    session_id: input.studioSessionId,
    purpose: "voice-stream",
    iat: now,
    exp: now + 60,
    jti: randomUUID(),
  };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}`;
  const signature = createHmac("sha256", requiredSecret("AI_ENGINE_SESSION_SECRET"))
    .update(unsigned)
    .digest("base64url");
  const token = `${unsigned}.${signature}`;

  const publicUrl = process.env.AI_ENGINE_PUBLIC_URL;
  if (!publicUrl) throw new AiEngineError("AI_ENGINE_PUBLIC_URL is not configured.", 503);
  let wsBase: URL;
  try {
    wsBase = new URL(publicUrl);
  } catch {
    throw new AiEngineError("AI_ENGINE_PUBLIC_URL is invalid.", 503);
  }
  if (!["http:", "https:", "ws:", "wss:"].includes(wsBase.protocol) || wsBase.username || wsBase.password) {
    throw new AiEngineError("AI_ENGINE_PUBLIC_URL must be a WebSocket or HTTP(S) URL without credentials.", 503);
  }
  if (wsBase.protocol === "http:") wsBase.protocol = "ws:";
  if (wsBase.protocol === "https:") wsBase.protocol = "wss:";
  wsBase.pathname = `${wsBase.pathname.replace(/\/$/, "")}/api/voice/stream`;
  wsBase.search = "";
  wsBase.hash = "";
  return { token, wsUrl: wsBase.toString() };
}
