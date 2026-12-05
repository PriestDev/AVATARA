"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, Mic, MicOff } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { UploadZone } from "@/components/dashboard/upload-zone";
import { VoiceRecorder } from "@/components/studio/voice-recorder";
import { api, hueOf, uploadFile } from "@/lib/client-api";
import { ImageAnimationClient } from "@/lib/studio/image-animation-client";
import { PythonVoiceClient } from "@/lib/studio/python-voice-client";
import type { VoiceState } from "@/lib/studio/voice-client";
import type { ApiCharacter, ApiVoice } from "@/types";

type StudioMode = "IMAGE_ANIMATION" | "VOICE_CHANGER" | "COMBINED";
type ServiceStatus = "IDLE" | "CONNECTING" | "ACTIVE" | "SIMULATED" | "STOPPED" | "FAILED";
type UsageSummary = {
  trialSecondsRemaining: number;
  purchasedSeconds: number;
  activeSession: {
    mode: StudioMode;
    elapsedSeconds: number;
  } | null;
  history: Array<{
    mode: StudioMode;
    status: string;
    startedAt: string;
    endedAt: string | null;
    billedSeconds: number;
  }>;
};

const VOICE_LABEL: Record<VoiceState, string> = {
  idle: "Idle",
  connecting: "Connecting",
  initializing_voice: "Initializing",
  ready: "Listening",
  converting: "Audio playing",
  reconnecting: "Reconnecting",
  ended: "Stopped",
  error: "Error",
};
const MODES: Array<{ id: StudioMode; title: string; description: string }> = [
  { id: "IMAGE_ANIMATION", title: "Image Animation", description: "Animate a selected portrait from your camera using a configured worker." },
  { id: "VOICE_CHANGER", title: "Voice Changer", description: "Stream your microphone through the independent Python voice engine." },
  { id: "COMBINED", title: "Combined Avatar", description: "Coordinate portrait animation and voice streaming in one session." },
];

export default function Studio() {
  const [mode, setMode] = useState<StudioMode>("COMBINED");
  const [chars, setChars] = useState<ApiCharacter[]>([]);
  const [charId, setCharId] = useState("");
  const [voices, setVoices] = useState<ApiVoice[]>([]);
  const [voiceId, setVoiceId] = useState("");
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState("");
  const [camId, setCamId] = useState("");
  const [consent, setConsent] = useState(false);
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [animationStatus, setAnimationStatus] = useState<ServiceStatus>("IDLE");
  const [animationMessage, setAnimationMessage] = useState("Portrait animation is not started.");
  const [engineMode, setEngineMode] = useState<{ provider: string; simulated: boolean; message: string }>();
  const [mockMode, setMockMode] = useState(false);
  const [stats, setStats] = useState({ rttMs: 0, serverMs: 0, bufferMs: 0, underruns: 0 });
  const [timingOffsetMs, setTimingOffsetMs] = useState<number | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [usage, setUsage] = useState<UsageSummary>();

  const [sessionId, setSessionId] = useState("");
  const voiceClient = useRef<PythonVoiceClient>();
  const animationClient = useRef<ImageAnimationClient>();
  const cameraStream = useRef<MediaStream>();
  const cameraVideo = useRef<HTMLVideoElement>(null);
  const outputVideo = useRef<HTMLVideoElement>(null);

  const character = chars.find((item) => item.id === charId);
  const active = Boolean(sessionId);
  const needsImage = mode !== "VOICE_CHANGER";
  const needsVoice = mode !== "IMAGE_ANIMATION";

  const refreshUsage = useCallback(async () => {
    try {
      setUsage(await api<UsageSummary>("/api/usage", { cache: "no-store" }));
    } catch (e) {
      setError((current) => current || (e as Error).message);
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    setMics(devices.filter((item) => item.kind === "audioinput"));
    setCams(devices.filter((item) => item.kind === "videoinput"));
  }, []);

  useEffect(() => {
    api<ApiCharacter[]>("/api/characters")
      .then((items) => {
        const withPortraits = items.filter((item) => Boolean(item.imageUrl));
        setChars(withPortraits);
      })
      .catch((e: Error) => setError(e.message));
    Promise.all([
      api<ApiVoice[]>("/api/voices"),
      api<{ mode: "mock" | "unavailable" }>("/api/voice/engine-ticket"),
    ]).then(([items, engine]) => {
      const available = items.filter((item) => item.status !== "FAILED");
      setVoices(available);
      setMockMode(engine.mode === "mock");
      setVoiceId(available[0]?.id ?? (engine.mode === "mock" ? "mock-simulated" : ""));
    }).catch((e: Error) => setError(e.message));
    void refreshUsage();
    const usageTimer = window.setInterval(() => void refreshUsage(), 5_000);
    void refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", refreshDevices);
      window.clearInterval(usageTimer);
      void voiceClient.current?.stop();
      animationClient.current?.closeConnection();
      cameraStream.current?.getTracks().forEach((track) => track.stop());
    };
  }, [refreshDevices, refreshUsage]);

  useEffect(() => {
    if (cameraVideo.current && cameraStream.current) cameraVideo.current.srcObject = cameraStream.current;
  }, [cameraOn]);

  useEffect(() => {
    if (voiceState !== "error" || !sessionId) return;
    const id = sessionId;
    void voiceClient.current?.stop();
    void api(`/api/studio/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ service: "voice", status: "FAILED", avgLatencyMs: Math.round(voiceClient.current?.avgRtt ?? 0), liveVoice: voiceId }),
    }).catch((e: Error) => setError((current) => current || e.message));
  }, [voiceState, voiceId, sessionId]);

  async function ensureCamera() {
    if (cameraStream.current?.getVideoTracks().some((track) => track.readyState === "live")) {
      setCameraOn(true);
      return cameraStream.current;
    }
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is not available in this browser.");
    const stream = await navigator.mediaDevices.getUserMedia({
      video: camId ? { deviceId: { exact: camId } } : true,
      audio: false,
    });
    cameraStream.current = stream;
    setCameraOn(true);
    await refreshDevices();
    return stream;
  }

  async function uploadPortrait(file?: File) {
    if (!file) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5_000_000) {
      setError("Use a JPG, PNG, or WebP portrait under 5 MB.");
      return;
    }
    if (!consent) {
      setError("Confirm you have permission to use this portrait.");
      return;
    }
    setBusy(true);
    try {
      const imageUrl = await uploadFile(file, "IMAGE", setUploadProgress);
      const created = await api<ApiCharacter>("/api/characters", {
        method: "POST",
        body: JSON.stringify({
          name: file.name.replace(/\.[^.]+$/, "").trim().slice(0, 80) || "Uploaded portrait",
          imageUrl,
          consent: true,
        }),
      });
      setChars((current) => [created, ...current]);
      setCharId(created.id);
      setNotice("Portrait uploaded and added to your saved characters.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  async function saveVoiceSample(file: File) {
    if (!consent) {
      setError("Confirm you have permission to use this voice sample.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const sampleUrl = await uploadFile(file, "AUDIO", setUploadProgress);
      const created = await api<ApiVoice>("/api/voices", {
        method: "POST",
        body: JSON.stringify({
          name: file.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Recorded voice",
          sampleUrl,
          consent: true,
        }),
      });
      setVoices((current) => [created, ...current]);
      setVoiceId(created.id);
      setNotice("Voice sample saved. It remains pending until a real enrollment provider is connected.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  async function startVoice(id: string) {
    if (!voiceId) throw new Error("Select a saved voice profile first.");
    setVoiceState("connecting");
    const client = new PythonVoiceClient({
      onState: setVoiceState,
      onError: setError,
      onVoices: () => {},
      onMode: (engine) => {
        setEngineMode(engine);
        if (engine.simulated) setNotice(engine.message);
      },
      onStats: setStats,
    });
    voiceClient.current = client;
    await client.start(micId || undefined, voiceId, id);
  }

  async function startAnimation(id: string) {
    if (!character?.imageUrl) throw new Error("Select a saved portrait first.");
    const camera = await ensureCamera();
    setAnimationStatus("CONNECTING");
    setAnimationMessage("Connecting camera and portrait animation worker…");
    const client = new ImageAnimationClient(
      (stream) => {
        if (outputVideo.current) outputVideo.current.srcObject = stream;
      },
      (message) => {
        setError(message);
        void api(`/api/studio/sessions/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ service: "animation", status: "FAILED" }),
        }).catch(() => null);
      },
    );
    animationClient.current = client;
    try {
      const result = await client.start({ sessionId: id, characterId: character.id, camera });
      setAnimationStatus(result.simulated ? "SIMULATED" : "ACTIVE");
      setAnimationMessage(result.message);
    } catch (e) {
      setAnimationStatus("FAILED");
      setAnimationMessage("Portrait animation failed; voice conversion remains independent.");
      await api(`/api/studio/sessions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ service: "animation", status: "FAILED" }),
      }).catch(() => null);
      throw e;
    }
  }

  async function startSession() {
    setError("");
    setNotice("");
    if (!consent) return setError("Confirm you have permission to use the selected portrait and voice.");
    if (needsImage && !character?.imageUrl) return setError("Select or upload a portrait first.");
    if (needsVoice && !voiceId) return setError("Select or upload a voice profile first.");
    setBusy(true);
    try {
      const session = await api<{ id: string }>("/api/studio/sessions", {
        method: "POST",
        body: JSON.stringify({
          mode,
          ...(needsImage && character ? { characterId: character.id } : {}),
        }),
      });
      setSessionId(session.id);
      const services: Promise<void>[] = [];
      if (needsImage) services.push(startAnimation(session.id));
      if (needsVoice) services.push(startVoice(session.id));
      const results = await Promise.allSettled(services);
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length) {
        setError(failures.map((result) => result.status === "rejected" ? (result.reason as Error).message : "").filter(Boolean).join(" "));
      }
      const timing = await api<{ timingOffsetMs: number | null }>(`/api/studio/sessions/${session.id}`).catch(() => null);
      if (timing) setTimingOffsetMs(timing.timingOffsetMs);
    } catch (e) {
      setError((e as Error).message || "Could not start the studio session.");
    } finally {
      setBusy(false);
    }
  }

  async function stopVoice() {
    const id = sessionId;
    if (!id) return;
    await voiceClient.current?.stop();
    await api(`/api/studio/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        service: "voice",
        status: "STOPPED",
        avgLatencyMs: Math.round(voiceClient.current?.avgRtt ?? 0),
        liveVoice: voiceId,
      }),
    });
    setVoiceState("ended");
    const state = await api<{ endedAt: string | null }>(`/api/studio/sessions/${id}`);
    if (state.endedAt) setSessionId("");
  }

  async function stopAnimation() {
    const id = sessionId;
    if (!id) return;
    animationClient.current?.closeConnection();
    await animationClient.current?.stop(id);
    animationClient.current = undefined;
    outputVideo.current?.srcObject && (outputVideo.current.srcObject = null);
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = undefined;
    setCameraOn(false);
    setAnimationStatus("STOPPED");
    setAnimationMessage("Portrait animation stopped.");
    const state = await api<{ endedAt: string | null }>(`/api/studio/sessions/${id}`);
    if (state.endedAt) setSessionId("");
  }

  async function stopSession() {
    const id = sessionId;
    if (!id) return;
    setBusy(true);
    const localStops: Promise<void>[] = [];
    if (needsVoice && voiceState !== "ended" && voiceState !== "idle") {
      localStops.push(voiceClient.current?.stop() ?? Promise.resolve());
    }
    if (needsImage) {
      animationClient.current?.closeConnection();
      if (outputVideo.current) outputVideo.current.srcObject = null;
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = undefined;
      setCameraOn(false);
    }
    await Promise.allSettled(localStops);
    try {
      await api(`/api/studio/sessions/${id}`, { method: "POST", body: JSON.stringify({
        avgLatencyMs: Math.round(voiceClient.current?.avgRtt ?? 0),
        liveVoice: voiceId || undefined,
      }) });
      setSessionId("");
      setVoiceState("ended");
      setAnimationStatus("STOPPED");
      setAnimationMessage("Studio session stopped.");
      setTimingOffsetMs(null);
    } catch (e) {
      setError((e as Error).message);
      const current = await api<{ endedAt: string | null }>(`/api/studio/sessions/${id}`).catch(() => null);
      if (current?.endedAt) setSessionId("");
    } finally {
      setBusy(false);
    }
  }

  async function toggleCamera() {
    if (cameraStream.current) {
      if (animationActive && sessionId) {
        await stopAnimation();
        return;
      }
      animationClient.current?.closeConnection();
      cameraStream.current.getTracks().forEach((track) => track.stop());
      cameraStream.current = undefined;
      setCameraOn(false);
      if (animationStatus === "ACTIVE" || animationStatus === "SIMULATED") {
        setAnimationStatus("FAILED");
        setAnimationMessage("Camera stopped; restart animation to reconnect.");
      }
      return;
    }
    try {
      await ensureCamera();
    } catch {
      setError("Camera permission denied or no camera found.");
    }
  }

  const animationActive = animationStatus === "ACTIVE" || animationStatus === "SIMULATED" || animationStatus === "CONNECTING";
  const voiceActive = ["connecting", "initializing_voice", "ready", "converting", "reconnecting"].includes(voiceState);

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Live Studio</h1>
        <Link href="/dashboard" className="text-sm text-neutral-400">← Dashboard</Link>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-300">{notice}</p>}

      <nav className="grid gap-3 md:grid-cols-3" aria-label="Studio mode">
        {MODES.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`card text-left ${mode === item.id ? "border-accent" : ""}`}
            aria-pressed={mode === item.id}
            disabled={active || busy}
            onClick={() => setMode(item.id)}
          >
            <span className="block font-medium">{item.title}</span>
            <span className="mt-1 block text-xs text-neutral-400">{item.description}</span>
          </button>
        ))}
      </nav>

      <section className="card flex flex-wrap items-center justify-between gap-3 text-sm" aria-label="Usage wallet">
        <p>Free trial: <b>{usage?.trialSecondsRemaining ?? "—"} sec</b></p>
        <p>Purchased time: <b>{usage?.purchasedSeconds ?? "—"} sec</b></p>
        <p>
          Billable processing: <b>{usage?.activeSession
            ? `${usage.activeSession.elapsedSeconds} sec · ${usage.activeSession.mode.replaceAll("_", " ")}`
            : "Not active"}</b>
        </p>
      </section>

      <section aria-labelledby="camera-preview-title" className="card space-y-3">
        <h2 id="camera-preview-title" className="font-medium">Camera preview</h2>
        <div className="relative aspect-video overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
          {character?.imageUrl
            ? <Avatar c={{ name: character.name, image: character.imageUrl, hue: hueOf(character.id) }} className="h-full w-full text-8xl opacity-80" />
            : <p className="grid h-full place-items-center text-neutral-500">Upload or select a portrait to preview.</p>}
          <video ref={outputVideo} autoPlay muted playsInline className={`absolute inset-0 h-full w-full object-cover ${animationStatus === "ACTIVE" ? "" : "hidden"}`} />
          <span className="absolute left-3 top-3 rounded-full bg-black/70 px-3 py-1 text-xs text-amber-200">
            {character?.imageUrl ? animationMessage : "Waiting for a portrait"}
          </span>
          {cameraOn && <video ref={cameraVideo} autoPlay muted playsInline className="absolute bottom-3 right-3 w-36 rounded-lg border border-neutral-700" />}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="space-y-3">
          <div className="card grid gap-2 text-sm sm:grid-cols-2">
            {(mode !== "VOICE_CHANGER") && <p>Image animation: <b>{animationStatus}</b></p>}
            {(mode !== "IMAGE_ANIMATION") && <p>Voice conversion: <b>{engineMode?.simulated && voiceState === "converting" ? "Mock test audio" : VOICE_LABEL[voiceState]}</b></p>}
            {mode !== "IMAGE_ANIMATION" && <p>Audio latency: <b>{stats.rttMs ? `${stats.rttMs} ms round trip (${stats.serverMs} ms processing)` : "—"}</b> · buffer {stats.bufferMs} ms · underruns {stats.underruns}</p>}
            {mode === "COMBINED" && <p>A/V startup offset: <b>{timingOffsetMs === null ? "Not available" : `${timingOffsetMs} ms; frame-level lip-sync is not implemented`}</b></p>}
          </div>
          {engineMode?.simulated && needsVoice && <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">{engineMode.message} Microphone speech is not converted.</p>}
          {animationStatus === "SIMULATED" && <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-300">Mock animation output is a static portrait preview. Facial movement is not generated.</p>}
        </section>

        <aside className="space-y-4 text-sm">
          {needsImage && <div className="card space-y-2">
            <h2 className="font-medium">Portrait animation</h2>
            <label htmlFor="character" className="font-medium">Avatar portrait</label>
            <select id="character" className="input" value={charId} disabled={active || busy} onChange={(event) => setCharId(event.target.value)}>
              <option value="">Select a saved portrait</option>
              {chars.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <UploadZone label="Upload portrait (JPG, PNG, WebP ≤ 5 MB)" accept="image/jpeg,image/png,image/webp" onFile={(file) => void uploadPortrait(file)} />
            <label htmlFor="camera" className="font-medium">Camera</label>
            <select id="camera" className="input" value={camId} disabled={cameraOn} onChange={(event) => setCamId(event.target.value)}>
              <option value="">Default</option>
              {cams.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>)}
            </select>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void toggleCamera()}>
              {cameraOn ? <CameraOff size={14} /> : <Camera size={14} />}{cameraOn ? "Stop camera preview" : "Enable camera"}
            </Button>
          </div>}

          {needsVoice && <div className="card space-y-2">
            <label htmlFor="voice" className="font-medium">Voice profile</label>
            <select id="voice" className="input" value={voiceId} disabled={active || busy} onChange={(event) => setVoiceId(event.target.value)}>
              <option value="">Select a saved voice</option>
              {voices.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.status.toLowerCase()})</option>)}
              {mockMode && <option value="mock-simulated">Simulated test tone (mock)</option>}
            </select>
            <UploadZone label="Upload voice sample (≤ 20 MB)" accept="audio/*" onFile={(file) => file && void saveVoiceSample(file)} />
            <VoiceRecorder disabled={busy || active} onRecorded={(file) => void saveVoiceSample(file)} />
            <label htmlFor="microphone" className="mt-2 block font-medium">Microphone</label>
            <select id="microphone" className="input" value={micId} disabled={active || busy} onChange={(event) => setMicId(event.target.value)}>
              <option value="">Default</option>
              {mics.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>)}
            </select>
            <Button type="button" variant="outline" disabled={!voiceActive} onClick={() => { const next = !muted; setMuted(next); if (voiceClient.current) voiceClient.current.muted = next; }}>
              {muted ? <MicOff size={14} /> : <Mic size={14} />}{muted ? "Unmute input" : "Mute input"}
            </Button>
          </div>}

          <label className="flex gap-2 text-neutral-300">
            <input type="checkbox" checked={consent} disabled={active || busy} onChange={(event) => setConsent(event.target.checked)} />
            I have permission to use the selected portrait and voice.
          </label>
          <div className="flex flex-wrap gap-2">
            {!active
              ? <Button disabled={busy} onClick={() => void startSession()}>{busy ? "Starting…" : mode === "COMBINED" ? "Start Session" : mode === "IMAGE_ANIMATION" ? "Start Animation" : "Start Voice Conversion"}</Button>
              : <Button variant="destructive" disabled={busy} onClick={() => void stopSession()}>{busy ? "Stopping…" : "Stop Session"}</Button>}
            {active && needsImage && animationActive && <Button variant="outline" disabled={busy} onClick={() => void stopAnimation()}>Stop animation only</Button>}
            {active && needsVoice && voiceActive && <Button variant="outline" disabled={busy} onClick={() => void stopVoice()}>Stop voice only</Button>}
          </div>
          {sessionId && <p className="break-all text-xs text-neutral-500">Shared session: {sessionId}</p>}
        </aside>
      </div>

      {uploadProgress !== null && <div className="h-1.5 rounded bg-neutral-800" role="progressbar" aria-valuenow={uploadProgress}>
        <div className="h-full rounded bg-accent" style={{ width: `${uploadProgress}%` }} />
      </div>}

      <section className="card text-sm">
        <h2 className="mb-2 font-medium">Usage history</h2>
        {usage?.history.length
          ? <ul className="space-y-1 text-neutral-300">
            {usage.history.map((item, index) => (
              <li key={`${item.startedAt}-${index}`}>
                {new Date(item.startedAt).toLocaleString()} · {item.mode.replaceAll("_", " ")} · {item.billedSeconds} sec · {item.status.toLowerCase()}
              </li>
            ))}
          </ul>
          : <p className="text-neutral-500">No billable sessions yet.</p>}
      </section>

      <section className="card text-sm">
        <h2 className="mb-2 font-medium">OBS and calling apps</h2>
        <ol className="list-decimal space-y-1 pl-5 text-neutral-300">
          <li>Capture the Studio browser window in OBS. An animated worker stream appears in the main preview only when a compatible worker is configured.</li>
          <li>Use OBS Virtual Camera as the calling app&apos;s camera input.</li>
          <li>Route Studio playback to OBS/virtual audio cable, then choose that virtual device as the calling app&apos;s microphone.</li>
          <li>Test video and audio independently. Combined mode currently does not perform lip synchronization.</li>
        </ol>
        <p className="mt-2 text-xs text-neutral-500">Browsers cannot create system-wide virtual camera or microphone devices. Mock voice is a test tone; mock animation is a static portrait.</p>
      </section>
    </main>
  );
}
