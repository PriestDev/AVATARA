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
  answerSdp?: string;
  message: string;
}

export async function createAnimationSession(opts: {
  portraitUrl: string;
  characterId: string;
  studioSessionId: string;
  cameraOfferSdp?: string;
}): Promise<AnimationSessionDescriptor> {
  if (process.env.APP_MODE === "mock") {
    return { provider: "mock", simulated: true, message: "Mock mode: portrait is static; no facial animation is generated." };
  }
  if (!opts.cameraOfferSdp) throw new Error("ANIMATION_CAMERA_OFFER_REQUIRED");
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
      cameraOffer: { type: "offer", sdp: opts.cameraOfferSdp },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!r?.ok) throw new Error("ANIMATION_WORKER_REQUEST_FAILED");
  const d = await r.json() as { id?: string; cameraAnswer?: { type?: string; sdp?: string } };
  if (!d.id || d.cameraAnswer?.type !== "answer" || !d.cameraAnswer.sdp) throw new Error("ANIMATION_WORKER_NO_WEBRTC_ANSWER");
  return {
    provider: process.env.ANIMATION_PROVIDER,
    simulated: false,
    sessionId: d.id,
    answerSdp: d.cameraAnswer.sdp,
    message: "Portrait animation worker connected; camera and portrait stream over WebRTC.",
  };
}

export async function stopAnimationSession(workerSessionId: string): Promise<void> {
  const url = process.env.ANIMATION_WORKER_URL?.replace(/\/$/, "");
  const token = process.env.ANIMATION_WORKER_TOKEN;
  if (!url || !token) throw new AnimationNotConfiguredError();
  const response = await fetch(`${url}/sessions/${encodeURIComponent(workerSessionId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (!response?.ok && response?.status !== 404) throw new Error("ANIMATION_WORKER_STOP_FAILED");
}
