"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Room, RoomEvent, Track } from "livekit-client";
import { Mic, MicOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EndCallDialog } from "@/components/call/end-call-dialog";
import { redirectToLogin } from "@/lib/client-api";

type Phase = "connecting" | "waiting" | "connected" | "reconnecting" | "ended" | "error";
const PHASE: Record<Phase, string> = { connecting: "Connecting", waiting: "Waiting for avatar", connected: "Avatar connected", reconnecting: "Reconnecting", ended: "Ended", error: "Error" };
const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export default function CallPage() {
  const { sessionId } = useParams<{ sessionId: string }>(); const router = useRouter();
  const [phase, setPhase] = useState<Phase>("connecting"); const [err, setErr] = useState(""); const [pipeline, setPipeline] = useState("");
  const [mic, setMic] = useState<"starting" | "on" | "muted" | "unavailable">("starting"); const [micErr, setMicErr] = useState("");
  const [secs, setSecs] = useState(0);
  const vRef = useRef<HTMLVideoElement>(null); const aRef = useRef<HTMLAudioElement>(null);
  const room = useRef<Room>(); const micRoom = useRef<Room>(); const hasVideo = useRef(false);

  useEffect(() => { const t = setInterval(() => setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const raw = sessionStorage.getItem(`av.call.${sessionId}`);
    if (!raw) { setPhase("error"); setErr("Session credentials not found. Start a new call from the dashboard."); return; }
    const c = JSON.parse(raw) as { url: string; token: string; pipeline: string }; setPipeline(c.pipeline);
    const r = new Room(); room.current = r;
    r.on(RoomEvent.TrackSubscribed, (t) => {
      if (t.kind === Track.Kind.Video && vRef.current) { t.attach(vRef.current); hasVideo.current = true; setPhase("connected"); }
      else if (t.kind === Track.Kind.Audio && aRef.current) t.attach(aRef.current);
    });
    r.on(RoomEvent.Reconnecting, () => setPhase("reconnecting"));
    r.on(RoomEvent.Reconnected, () => setPhase(hasVideo.current ? "connected" : "waiting"));
    r.on(RoomEvent.Disconnected, () => setPhase((p) => { if (p === "ended") return p; setErr("Disconnected from the avatar room. The session may have expired."); return "error"; }));
    r.connect(c.url, c.token).then(() => setPhase("waiting")).catch(() => { setPhase("error"); setErr("Could not join the avatar room. The session may have expired."); });
    // Mic goes to our own LiveKit room for the (external) media worker. D-ID echo sessions ignore the user's mic.
    fetch("/api/livekit/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId }) })
      .then(async (res) => { if (res.status === 401) { redirectToLogin(); return; } const d = await res.json(); if (!res.ok) throw new Error(d.error ?? "LiveKit unavailable."); const m = new Room(); micRoom.current = m; await m.connect(d.url, d.token); await m.localParticipant.setMicrophoneEnabled(true); setMic("on"); })
      .catch((e: Error) => { setMic("unavailable"); setMicErr(e.message || "Microphone unavailable."); });
    return () => { r.disconnect(); micRoom.current?.disconnect(); };
  }, [sessionId]);

  async function toggleMic() {
    const on = mic === "muted"; await micRoom.current?.localParticipant.setMicrophoneEnabled(on); setMic(on ? "on" : "muted");
  }
  async function end() {
    setPhase("ended");
    await fetch(`/api/sessions/${sessionId}/end`, { method: "POST" }).catch(() => null);
    room.current?.disconnect(); micRoom.current?.disconnect(); sessionStorage.removeItem(`av.call.${sessionId}`); router.push("/dashboard");
  }
  const notice = pipeline === "voice_provider_pending" ? "Voice conversion is not connected yet, so the avatar will not speak your voice." : pipeline === "worker_required" ? "A voice provider is set, but the avatar only speaks when the external media worker streams audio into the session." : "";

  return (
    <main className="flex h-screen flex-col bg-black p-3 sm:p-4">
      {notice && <div className="mb-2 rounded-lg bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-300">{notice} Avatar and voice are AI-generated.</div>}
      <div className="relative flex-1 overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950">
        <video ref={vRef} autoPlay playsInline muted className="h-full w-full object-cover" /><audio ref={aRef} autoPlay />
        {phase !== "connected" && <div className="absolute inset-0 grid place-items-center text-neutral-400"><div className="text-center" role="status">
          <p>{PHASE[phase]}{phase === "connecting" || phase === "waiting" || phase === "reconnecting" ? "…" : ""}</p>
          {err && <p className="mt-2 max-w-sm text-sm text-red-400">{err}</p>}
          {phase === "error" && <Button className="mt-4" onClick={() => router.push("/dashboard")}>Back to dashboard</Button>}</div></div>}
        <div className="absolute left-4 top-4 flex items-center gap-3 rounded-full bg-black/60 px-3 py-1.5 text-sm">
          <span className={phase === "connected" ? "text-emerald-400" : "text-neutral-400"}>● {PHASE[phase]}</span><span className="tabular-nums text-neutral-400">{fmt(secs)}</span></div>
        <div className="absolute bottom-4 left-4 rounded-full bg-black/60 px-3 py-1.5 text-xs text-neutral-300" aria-live="polite">
          {mic === "starting" ? "Starting microphone…" : mic === "unavailable" ? `Audio input unavailable: ${micErr}` : mic === "muted" ? "Mic muted" : "Mic on — voice processing not connected"}</div>
      </div>
      <div className="flex items-center justify-center gap-3 py-4">
        <Button variant="outline" size="icon" aria-label={mic === "muted" ? "Unmute" : "Mute"} disabled={mic === "starting" || mic === "unavailable"} onClick={toggleMic}>{mic === "muted" ? <MicOff size={18} /> : <Mic size={18} />}</Button>
        <EndCallDialog onConfirm={end} />
      </div>
    </main>
  );
}
