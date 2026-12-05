"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, MicOff, Camera, CameraOff } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { api, hueOf } from "@/lib/client-api";
import { PythonVoiceClient } from "@/lib/studio/python-voice-client";
import type { VoiceState } from "@/lib/studio/voice-client";
import type { ApiCharacter, ApiVoice } from "@/types";

const LABEL: Record<VoiceState, string> = { idle: "Idle", connecting: "Connecting", initializing_voice: "Initializing voice", ready: "Listening", converting: "Speaking (converted audio playing)", reconnecting: "Reconnecting", ended: "Ended", error: "Error" };
export default function Studio() {
  const [chars, setChars] = useState<ApiCharacter[]>([]); const [charId, setCharId] = useState("");
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]); const [cams, setCams] = useState<MediaDeviceInfo[]>([]); const [micId, setMicId] = useState(""); const [camId, setCamId] = useState("");
  const [voices, setVoices] = useState<ApiVoice[]>([]); const [voice, setVoice] = useState(""); const [state, setState] = useState<VoiceState>("idle");
  const [stats, setStats] = useState({ rttMs: 0, serverMs: 0, bufferMs: 0, underruns: 0 }); const [muted, setMuted] = useState(false);
  const [cam, setCam] = useState(false); const [consent, setConsent] = useState(false); const [err, setErr] = useState("");
  const [engineMode, setEngineMode] = useState<{ provider: string; simulated: boolean; message: string }>();
  const [mockMode, setMockMode] = useState(false);
  const client = useRef<PythonVoiceClient>(); const sessionId = useRef<string>(); const camStream = useRef<MediaStream>(); const vRef = useRef<HTMLVideoElement>(null);
  const animationRef = useRef<HTMLVideoElement>(null);
  const [animation, setAnimation] = useState<{provider:string; simulated:boolean; videoStreamUrl?:string; message:string}>();
  const active = ["connecting", "initializing_voice", "ready", "converting", "reconnecting"].includes(state);
  const char = chars.find((c) => c.id === charId);

  const devices = useCallback(async () => { const d = await navigator.mediaDevices.enumerateDevices(); setMics(d.filter((x) => x.kind === "audioinput")); setCams(d.filter((x) => x.kind === "videoinput")); }, []);
  useEffect(() => {
    api<ApiCharacter[]>("/api/characters").then((c) => { setChars(c); setCharId(c[0]?.id ?? ""); }).catch((e: Error) => setErr(e.message));
    Promise.all([
      api<ApiVoice[]>("/api/voices"),
      api<{ mode: "mock" | "unavailable" }>("/api/voice/engine-ticket"),
    ]).then(([items, engine]) => {
      const available = items.filter((item) => item.status !== "FAILED");
      setVoices(available);
      setMockMode(engine.mode === "mock");
      setVoice(available[0]?.id ?? (engine.mode === "mock" ? "mock-simulated" : ""));
    }).catch((e: Error) => setErr(e.message));
    void devices(); navigator.mediaDevices.addEventListener("devicechange", devices);
    return () => { navigator.mediaDevices.removeEventListener("devicechange", devices); void client.current?.stop(); camStream.current?.getTracks().forEach((t) => t.stop()); };
  }, [devices]);
  useEffect(() => {
    if (state !== "error") return;
    void client.current?.stop();
    const activeSessionId = sessionId.current;
    if (!activeSessionId) return;
    sessionId.current = undefined;
    api(`/api/studio/sessions/${activeSessionId}`, { method: "POST", body: JSON.stringify({}) })
      .catch((e: Error) => setErr((current) => current || e.message));
  }, [state]);

  async function toggleCam() {
    if (cam) { camStream.current?.getTracks().forEach((t) => t.stop()); setCam(false); return; }
    try { camStream.current = await navigator.mediaDevices.getUserMedia({ video: camId ? { deviceId: { exact: camId } } : true }); if (vRef.current) vRef.current.srcObject = camStream.current; setCam(true); void devices(); }
    catch { setErr("Camera permission denied or no camera found."); }
  }
  async function startAvatar() {
    setErr("");
    if (!charId) return setErr("Select a character first."); if (!consent) return setErr("Please confirm you are authorized to use this character and voice.");
    if (!voice) return setErr("Select an available voice profile first.");
    try {
      const studioSessionId = (await api<{ id: string }>("/api/studio/sessions", { method: "POST", body: JSON.stringify({ characterId: charId }) })).id;
      sessionId.current = studioSessionId;
      const animation = await api<{provider:string; simulated:boolean; videoStreamUrl?:string; message:string}>("/api/studio/animation", { method: "POST", body: JSON.stringify({ studioSessionId: sessionId.current, characterId: charId }) });
      setAnimation(animation);
      if (animation.videoStreamUrl && animationRef.current) {
        animationRef.current.src = animation.videoStreamUrl;
        await animationRef.current.play().catch(() => null);
      }
      const c = (client.current = new PythonVoiceClient({
        onState: setState,
        onError: setErr,
        onVoices: () => {},
        onMode: setEngineMode,
        onStats: setStats,
      }));
      await c.start(micId || undefined, voice, studioSessionId);
    } catch (e) {
      setErr((e as Error).message || "Could not start.");
      setState("error");
      if (sessionId.current) {
        await api(`/api/studio/sessions/${sessionId.current}`, { method: "POST", body: JSON.stringify({}) }).catch(() => null);
        sessionId.current = undefined;
      }
    }
  }
  async function stopAvatar() {
    const c = client.current; await c?.stop();
    if (sessionId.current) await api(`/api/studio/sessions/${sessionId.current}`, { method: "POST", body: JSON.stringify({ avgLatencyMs: Math.round(c?.avgRtt ?? 0), liveVoice: voice || undefined }) }).catch(() => null);
    sessionId.current = undefined;
  }
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-semibold">Live Studio</h1><Link href="/dashboard" className="text-sm text-neutral-400">← Dashboard</Link></div>
      {err && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{err}</p>}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="space-y-3">
          <div className="relative aspect-video overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950">
            {char ? <Avatar c={{ name: char.name, image: char.imageUrl ?? undefined, hue: hueOf(char.id) }} className="h-full w-full text-8xl opacity-70" /> : <p className="grid h-full place-items-center text-neutral-500">Create a character on the dashboard first.</p>}
            {animation?.videoStreamUrl
              ? <video ref={animationRef} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-cover" />
              : null}
            <span className="absolute left-3 top-3 rounded-full bg-amber-500/20 px-3 py-1 text-xs text-amber-300">
              {animation ? animation.message : "Portrait animation: not started"}
            </span>
            <video ref={vRef} autoPlay muted playsInline className={`absolute bottom-3 right-3 w-36 rounded-lg border border-neutral-700 ${cam ? "" : "hidden"}`} />
          </div>
          <div className="card grid gap-2 text-sm sm:grid-cols-2">
            <p>Voice engine: <b>{engineMode?.simulated ? (state === "converting" ? "Mock test audio" : "Mock engine") : LABEL[state]}</b></p><p>Facial animation: <b>{animation?.provider ?? "not started"}{animation?.simulated ? " (simulated)" : ""}</b></p>
            <p>Latency: <b>{stats.rttMs ? `${stats.rttMs} ms round trip (${stats.serverMs} ms server)` : "—"}</b></p><p>Audio playback: <b>{state === "converting" ? "playing" : "idle"}</b> · buffer {stats.bufferMs} ms · underruns {stats.underruns}</p>
          </div>
          {engineMode?.simulated && <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">{engineMode.message} Microphone audio is not converted.</p>}
          <p className="text-xs text-neutral-500">{engineMode?.simulated ? "Only generated test audio is played; microphone speech is not converted." : "Only provider audio is played. Use wired headphones to avoid audio feeding back into your microphone."} Avatar and voice may be AI-generated.</p>
        </section>
        <aside className="space-y-4 text-sm">
          <div className="card space-y-2"><label className="font-medium" htmlFor="ch">Character</label>
            <select id="ch" className="input" value={charId} disabled={active} onChange={(e) => setCharId(e.target.value)}>{chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="card space-y-2"><label className="font-medium" htmlFor="vo">Live voice</label>
            <select id="vo" className="input" value={voice} disabled={active} onChange={(e) => setVoice(e.target.value)}>
              {voices.map((item) => <option key={item.id} value={item.id}>{item.name}{item.status === "PENDING" ? " (sample pending)" : ""}</option>)}
              {mockMode && <option value="mock-simulated">Simulated test tone (mock)</option>}
              {!voices.length && !mockMode && <option value="">No voice profiles available</option>}
            </select>
            <p className="text-xs text-neutral-500">Choose one of your saved voice profiles. In mock mode the engine emits a synthetic test tone; it does not convert speech.</p></div>
          <div className="card space-y-2"><label className="font-medium" htmlFor="mic">Microphone</label>
            <select id="mic" className="input" value={micId} disabled={active} onChange={(e) => setMicId(e.target.value)}><option value="">Default</option>{mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}</select>
            <label className="font-medium" htmlFor="cam">Camera</label>
            <select id="cam" className="input" value={camId} disabled={cam} onChange={(e) => setCamId(e.target.value)}><option value="">Default</option>{cams.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}</select></div>
          <label className="flex gap-2 text-neutral-300"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />I own, or have permission to use, this character and voice.</label>
          <div className="flex flex-wrap gap-2">
            {active ? <Button variant="destructive" onClick={stopAvatar}>Stop avatar</Button> : <Button onClick={startAvatar}>Start avatar</Button>}
            <Button variant="outline" onClick={toggleCam}>{cam ? <CameraOff size={14} /> : <Camera size={14} />}{cam ? "Stop camera" : "Start camera"}</Button>
            <Button variant="outline" disabled={!active} onClick={() => { const m = !muted; setMuted(m); if (client.current) client.current.muted = m; }}>{muted ? <MicOff size={14} /> : <Mic size={14} />}{muted ? "Unmute" : "Mute input"}</Button></div>
        </aside>
      </div>
      <section className="card text-sm"><h2 className="mb-2 font-medium">OBS setup</h2>
        <ol className="list-decimal space-y-1 pl-5 text-neutral-300"><li>Open this Studio and press Start avatar.</li><li>In OBS add Window Capture or Display Capture for this browser window.</li><li>Enable the browser output audio source or route this Studio&apos;s converted audio to OBS, then confirm the OBS meter moves.</li><li>To use in a call, capture OBS through a virtual camera and route OBS/converted audio through a virtual microphone or OBS audio bridge.</li><li>Choose those virtual devices in WhatsApp, Zoom or Meet and verify the video and audio in a test call.</li></ol>
        <p className="mt-2 text-xs text-neutral-500">A browser cannot create system-wide virtual camera or microphone devices. Use OBS Virtual Camera plus a virtual audio device or a dedicated desktop bridge. Video and converted audio are separate paths, so test both.</p></section>
    </main>
  );
}
