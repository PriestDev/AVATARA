import { fail, json, requireUserId } from "@/lib/api";
import { rateLimit } from "@/lib/rate-limit";
export async function POST() {
  const userId = await requireUserId(); if (!userId) return fail("Unauthorized", 401);
  if (!rateLimit(`vt:${userId}`, 20, 60_000)) return fail("Too many requests.", 429);
  if (process.env.APP_MODE === "mock") {
    return json({ provider: "mock", simulated: true, wsUrl: null, voices: ["mock-simulated"], currentVoice: "mock-simulated" });
  }
  const base = process.env.RESEMBLE_BASE_URL?.replace(/\/$/, ""), key = process.env.RESEMBLE_API_KEY;
  if (!base || !key) return fail("Resemble Live VC is not configured.", 503);
  if (/\/(?:detect)(?:\/|$)/i.test(base)) return fail("A Resemble Detect host is not a Live VC endpoint.", 400);
  if (process.env.RESEMBLE_BASIC_USER) return fail("This account uses basic auth, which can't be used safely from a browser. A proxy worker is required.", 501);
  const r = await fetch(`${base}/api/auth/ticket`, { method: "POST", headers: { "X-Api-Key": key }, cache: "no-store" }).catch(() => null);
  if (!r) return fail("Could not reach the Resemble server.", 502);
  if (r.status === 403) return fail("Resemble rejected the API key, or this account has no Live VC access.", 403);
  if (!r.ok) return fail("Resemble ticket request failed.", 502);
  const { ticket } = (await r.json()) as { ticket: string };
  return json({ wsUrl: `${base.replace(/^http/, "ws")}/ws?ticket=${encodeURIComponent(ticket)}&api_version=2.0.0` }); // single-use, expires in 30 s
}
