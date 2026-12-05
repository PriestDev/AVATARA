import { db } from "@/lib/db";
import { fail, json, requireUserId } from "@/lib/api";
import { testLivekit } from "@/services/livekit";
import { testResemble } from "@/services/resemble";
import { testStorage } from "@/services/r2";
import { testCartesia } from "@/services/cartesia";
import { testDeepgram } from "@/services/deepgram";
import { configStatus, isMockMode } from "@/lib/integrations";
// States: not_configured | configured (untested) | ok (tested) | failing. Only the DB has a real test so far.
export async function GET() {
  if (!(await requireUserId())) return fail("Unauthorized", 401);
  const cfg = configStatus();
  let database: "ok" | "failing" | "not_configured" = "not_configured";
  if (cfg.database.configured) { try { await db.$queryRaw`SELECT 1`; database = "ok"; } catch { database = "failing"; } }
  const state = (k: "did" | "livekit" | "voice" | "storage" | "resemble" | "animation" | "deepgram" | "cartesia") => (cfg[k].configured ? "configured" : "not_configured");
  return json({ mode: isMockMode() ? "mock" : "real", services: { database: { state: database }, did: { state: state("did"), missing: cfg.did.missing }, livekit: { state: state("livekit"), missing: cfg.livekit.missing }, voice: { state: state("voice"), missing: cfg.voice.missing }, storage: { state: state("storage"), missing: cfg.storage.missing }, resemble: { state: state("resemble"), missing: cfg.resemble.missing }, animation: { state: state("animation"), missing: cfg.animation.missing }, deepgram: { state: state("deepgram"), missing: cfg.deepgram.missing }, cartesia: { state: state("cartesia"), missing: cfg.cartesia.missing } } });
}
// Live tests. D-ID has no verified read-only endpoint (a real test would create a billable session), so it is not tested here.
export async function POST() {
  if (!(await requireUserId())) return fail("Unauthorized", 401);
  const cfg = configStatus();
  const run = async (on: boolean, fn: () => Promise<void>) => { if (!on) return "not_configured"; try { await fn(); return "ok"; } catch { return "failing"; } };
  return json({
    livekit: await run(cfg.livekit.configured, testLivekit),
    storage: await run(cfg.storage.configured, testStorage),
    resemble: cfg.resemble.configured ? await testResemble() : "not_configured",
    deepgram: await testDeepgram(),
    cartesia: await testCartesia(),
  });
}
