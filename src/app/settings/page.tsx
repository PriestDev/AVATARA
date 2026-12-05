"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { redirectToLogin } from "@/lib/client-api";
type Svc = { state: "ok" | "requires_access" | "configured" | "not_configured" | "failing"; missing?: string[] };
type Data = { mode: "mock" | "real"; services: Record<string, Svc> };
const LABEL: Record<string, string> = { database: "Database (MySQL)", did: "D-ID avatar", livekit: "LiveKit", voice: "Voice provider", storage: "File storage (R2)", resemble: "Resemble Live VC", animation: "Portrait animation worker" };
const STATE: Record<Svc["state"], [string, string]> = { ok: ["Successfully tested", "text-emerald-300"], requires_access: ["Requires account access", "text-amber-300"], configured: ["Configured (untested)", "text-amber-300"], not_configured: ["Not configured", "text-neutral-400"], failing: ["Failing", "text-red-400"] };
export default function Settings() {
  const [data, setData] = useState<Data | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setErr("");
    try { const r = await fetch("/api/integrations"); if (r.status === 401) { redirectToLogin(); return; } if (!r.ok) throw new Error("Could not load status."); setData(await r.json()); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, []);
  const test = async () => {
    setBusy(true); setErr("");
    try { const r = await fetch("/api/integrations", { method: "POST" }); if (r.status === 401) { redirectToLogin(); return; } if (!r.ok) throw new Error("Test failed to run."); const t = (await r.json()) as Record<string, Svc["state"]>;
      await load(); setData((d) => d && { ...d, services: Object.fromEntries(Object.entries(d.services).map(([k, v]) => [k, t[k] ? { ...v, state: t[k] } : v])) }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, [load]);
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-5 py-10">
      <Link href="/dashboard" className="text-sm text-neutral-400">← Dashboard</Link>
      <h1 className="text-2xl font-semibold">Integrations</h1>
      {data && <p className={`rounded-lg p-3 text-sm ${data.mode === "mock" ? "bg-amber-500/10 text-amber-300" : "bg-neutral-900 text-neutral-300"}`}>Mode: {data.mode === "mock" ? "Development / mock — external results are not real." : "Real APIs"}</p>}
      {err && <p role="alert" className="text-sm text-red-400">{err}</p>}
      <ul className="space-y-2">{data && Object.entries(data.services).map(([k, s]) => (
        <li key={k} className="card flex items-center justify-between py-3 text-sm"><div><p>{LABEL[k]}</p>{!!s.missing?.length && <p className="text-xs text-neutral-500">Missing: {s.missing.join(", ")}</p>}</div><span className={STATE[s.state][1]}>{STATE[s.state][0]}</span></li>))}</ul>
      <Button variant="outline" onClick={test} disabled={busy}>{busy ? "Testing…" : "Test connections"}</Button>
      <p className="text-xs text-neutral-500">Live tests: database, LiveKit and storage. D-ID is not tested here because a real test would create a billable session. Other services show whether their variables are set; secret values are never shown.</p>
    </main>
  );
}
