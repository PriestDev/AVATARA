// Reports which env vars are set. Names only — values are never returned.
export type IntegrationKey = "database" | "did" | "livekit" | "voice" | "storage" | "resemble" | "animation";
const REQUIRED: Record<IntegrationKey, string[]> = {
  database: ["DATABASE_URL"],
  did: ["DID_API_KEY", "DID_AGENT_ID"],
  livekit: ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"],
  voice: ["VOICE_PROVIDER", "VOICE_PROVIDER_API_KEY"],
  resemble: ["RESEMBLE_BASE_URL", "RESEMBLE_API_KEY"],
  animation: ["ANIMATION_PROVIDER", "ANIMATION_WORKER_URL", "ANIMATION_WORKER_TOKEN"],
  storage: ["CLOUDFLARE_R2_ACCOUNT_ID", "CLOUDFLARE_R2_ACCESS_KEY_ID", "CLOUDFLARE_R2_SECRET_ACCESS_KEY", "CLOUDFLARE_R2_BUCKET_NAME", "CLOUDFLARE_R2_PUBLIC_URL"],
};
export const isMockMode = () => process.env.APP_MODE === "mock";
export function configStatus() {
  if (isMockMode()) {
    const base = Object.fromEntries((Object.keys(REQUIRED) as IntegrationKey[]).map((k) => [k, { configured: false, missing: REQUIRED[k].filter((v) => !process.env[v]) }])) as Record<IntegrationKey, { configured: boolean; missing: string[] }>;
    base.voice = { configured: true, missing: [] };
    base.animation = { configured: true, missing: [] };
    return base;
  }
  return Object.fromEntries((Object.keys(REQUIRED) as IntegrationKey[]).map((k) => {
    const missing = REQUIRED[k].filter((v) => !process.env[v]);
    return [k, { configured: missing.length === 0, missing }];
  })) as Record<IntegrationKey, { configured: boolean; missing: string[] }>;
}
