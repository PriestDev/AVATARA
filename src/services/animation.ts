// Camera-driven portrait animation adapter. No verified hosted provider exists, so nothing is implemented.
// Candidate: a self-hosted GPU worker running a streaming portrait-animation model (e.g. PersonaLive, research code).
// Decart "live-avatar" is audio-driven, NOT camera-driven, and is not a substitute.
export interface AnimationSession { videoStream: MediaStream; close(): Promise<void> }
export interface AnimationProvider { readonly id: string; connect(opts: { portraitUrl: string; camera: MediaStream }): Promise<AnimationSession> }
export class AnimationNotConfiguredError extends Error { constructor() { super("No camera-driven animation provider is configured."); } }
export const animationConfigured = () => !!(process.env.ANIMATION_PROVIDER && process.env.ANIMATION_WORKER_URL);

export interface AnimationSessionDescriptor {
  provider: string;
  simulated: boolean;
  sessionId?: string;
  videoStreamUrl?: string;
  message: string;
}

export async function createAnimationSession(opts: {
  portraitUrl: string;
  characterId: string;
  studioSessionId: string;
  inputMode: "microphone" | "audio" | "script" | "generated";
  audioUrl?: string;
  script?: string;
}): Promise<AnimationSessionDescriptor> {
  if (process.env.APP_MODE === "mock") {
    return { provider: "mock", simulated: true, message: "Mock mode: portrait is static; no facial animation is generated." };
  }
  const url = process.env.ANIMATION_WORKER_URL?.replace(/\/$/, "");
  const token = process.env.ANIMATION_WORKER_TOKEN;
  if (!url || !process.env.ANIMATION_PROVIDER || !token) throw new AnimationNotConfiguredError();
  const r = await fetch(`${url}/sessions`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      portraitUrl: opts.portraitUrl,
      characterId: opts.characterId,
      studioSessionId: opts.studioSessionId,
      inputMode: opts.inputMode,
      audioUrl: opts.audioUrl,
      script: opts.script,
    }),
    cache: "no-store",
  }).catch(() => null);
  if (!r?.ok) throw new Error("ANIMATION_WORKER_REQUEST_FAILED");
  const d = await r.json() as { id?: string; videoStreamUrl?: string; status?: string };
  if (!d.videoStreamUrl) throw new Error("ANIMATION_WORKER_NO_STREAM");
  return {
    provider: process.env.ANIMATION_PROVIDER,
    simulated: false,
    sessionId: d.id,
    videoStreamUrl: d.videoStreamUrl,
    message: "Real portrait animation worker connected.",
  };
}
