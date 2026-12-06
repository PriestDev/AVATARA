"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, Maximize2, Mic, MicOff, Minimize2, Plus, Timer } from "lucide-react";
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
  { id: "VOICE_CHANGER", title: "Voice Changer", description: "Stream your microphone or convert an uploaded recording." },
  { id: "COMBINED", title: "Combined Avatar", description: "Coordinate portrait animation and voice streaming in one session." },
];
const formatTimer = (seconds: number | undefined) => seconds === undefined
  ? "--:--"
  : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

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
  const [sourceAudio, setSourceAudio] = useState<File>();
  const [convertedAudioUrl, setConvertedAudioUrl] = useState("");

  const [sessionId, setSessionId] = useState("");
  const voiceClient = useRef<PythonVoiceClient>();
  const animationClient = useRef<ImageAnimationClient>();
  const cameraStream = useRef<MediaStream>();
  const cameraVideo = useRef<HTMLVideoElement>(null);
  const outputVideo = useRef<HTMLVideoElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);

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
    const updateFullscreen = () => setPreviewFullscreen(document.fullscreenElement === previewRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  useEffect(() => () => {
    if (convertedAudioUrl) URL.revokeObjectURL(convertedAudioUrl);
  }, [convertedAudioUrl]);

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

  function selectSourceAudio(file?: File) {
    if (!file) return;
    const mimeType = file.type.split(";", 1)[0].trim().toLowerCase();
    if (!["audio/mpeg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/webm", "audio/ogg"].includes(mimeType)) {
      setError("Use an MP3, WAV, M4A, WebM, or OGG source recording.");
      return;
    }
    if (file.size < 1 || file.size > 20 * 1024 * 1024) {
      setError("Source recording must be no larger than 20 MB.");
      return;
    }
    setError("");
    setSourceAudio(file);
    setConvertedAudioUrl("");
  }

  async function convertRecording() {
    if (!sourceAudio || !voiceId || voiceId === "mock-simulated") {
      setError("Choose a source recording and a saved reference voice.");
      return;
    }
    if (!consent) {
      setError("Confirm you have permission to use this recording and voice.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const form = new FormData();
      form.set("voiceId", voiceId);
      form.set("source", sourceAudio, sourceAudio.name);
      const response = await fetch("/api/voice/convert", { method: "POST", body: form, cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error ?? "Voice conversion failed.");
      }
      if (response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "audio/wav") {
        throw new Error("The conversion service returned an unsupported audio format.");
      }
      const output = await response.blob();
      if (output.size < 12) throw new Error("The conversion service returned an empty audio file.");
      setConvertedAudioUrl(URL.createObjectURL(output));
      setNotice("Conversion complete. Play the generated WAV below.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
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
    } catch (e) {
      setAnimationStatus("FAILED");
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
      }
      return;
    }
    try {
      await ensureCamera();
    } catch {
      setError("Camera permission denied or no camera found.");
    }
  }

  async function togglePreviewFullscreen() {
    try {
      if (document.fullscreenElement === previewRef.current) {
        await document.exitFullscreen();
      } else if (previewRef.current?.requestFullscreen) {
        await previewRef.current.requestFullscreen();
      } else {
        throw new Error("Fullscreen is not supported by this browser.");
      }
    } catch {
      setError("Could not change fullscreen mode.");
    }
  }

  const animationActive = animationStatus === "ACTIVE" || animationStatus === "SIMULATED" || animationStatus === "CONNECTING";
  const voiceActive = ["connecting", "initializing_voice", "ready", "converting", "reconnecting"].includes(voiceState);

  return (
    <main className="mx-auto max-w-screen-2xl space-y-5 px-4 py-4 sm:px-6 sm:py-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Live Studio</h1>
        <div className="flex items-center gap-3">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-neutral-800 px-2.5 py-1 text-xs tabular-nums text-neutral-300"
            aria-label={`Available time: ${formatTimer(usage ? usage.trialSecondsRemaining + usage.purchasedSeconds : undefined)}`}
            title={`Free trial ${formatTimer(usage?.trialSecondsRemaining)} · Purchased ${formatTimer(usage?.purchasedSeconds)}`}
          >
            <Timer size={14} aria-hidden="true" />
            {formatTimer(usage ? usage.trialSecondsRemaining + usage.purchasedSeconds : undefined)}
          </span>
          <Button asChild className="h-8 px-3">
            <Link href="/top-up"><Plus size={14} aria-hidden="true" />Top up</Link>
          </Button>
          <Link href="/dashboard" className="text-sm text-neutral-400">← Dashboard</Link>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-300">{notice}</p>}

      <nav className="grid grid-cols-3 gap-3" aria-label="Studio mode">
        {MODES.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`min-w-0 rounded-lg border px-4 py-3 text-left transition ${mode === item.id ? "border-accent bg-neutral-900" : "border-neutral-800 bg-neutral-900/40 hover:bg-neutral-900"}`}
            aria-pressed={mode === item.id}
            disabled={active || busy}
            onClick={() => setMode(item.id)}
          >
            <span className="block truncate text-sm font-medium">{item.title}</span>
            <span className="mt-0.5 hidden text-xs text-neutral-400 2xl:block">{item.description}</span>
          </button>
        ))}
      </nav>

      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(190px,0.78fr)_minmax(360px,1.7fr)_minmax(270px,1fr)]">
        <section aria-labelledby="camera-settings-title" className="card flex h-full flex-col gap-3 p-4">
          <h2 id="camera-settings-title" className="font-medium">Camera</h2>
          {!needsImage && <p className="text-xs text-neutral-500">Optional preview; Voice Changer does not use the camera.</p>}
          <div className="space-y-3">
            <label htmlFor="camera" className="block text-xs text-neutral-400">Camera input</label>
            <select id="camera" className="input" value={camId} disabled={cameraOn} onChange={(event) => setCamId(event.target.value)}>
              <option value="">Default camera</option>
              {cams.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>)}
            </select>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void toggleCamera()}>
              {cameraOn ? <CameraOff size={14} /> : <Camera size={14} />}{cameraOn ? "Stop camera" : "Enable camera"}
            </Button>
          </div>
          <div className="relative aspect-video overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950">
            {cameraOn
              ? <video ref={cameraVideo} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-cover" />
              : <div className="grid h-full place-items-center px-3 text-center text-xs text-neutral-500">
                <span><Camera size={22} className="mx-auto mb-2 opacity-60" />Camera preview appears here</span>
              </div>}
            <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-1 text-[10px] text-neutral-300">
              {cameraOn ? "Camera on" : "Camera off"}
            </span>
          </div>
        </section>

        <section aria-labelledby="camera-preview-title" className="flex min-w-0 flex-col gap-3">
          <h2 id="camera-preview-title" className="sr-only">{needsImage ? "Portrait preview" : "Voice session"}</h2>
          <div
            ref={previewRef}
            className={previewFullscreen ? "flex h-screen w-screen flex-col gap-3 bg-black p-4" : "flex flex-1 flex-col gap-3"}
          >
            <div className={`card group relative flex-1 overflow-hidden bg-neutral-950 p-0 ${previewFullscreen ? "min-h-0 rounded-xl" : "min-h-[260px] rounded-xl"}`}>
              {needsImage && <Button
                type="button"
                variant="outline"
                size="icon"
                className="pointer-events-none absolute right-3 top-3 z-10 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
                aria-label={previewFullscreen ? "Exit fullscreen portrait" : "View portrait fullscreen"}
                title={previewFullscreen ? "Exit fullscreen" : "View fullscreen"}
                onClick={() => void togglePreviewFullscreen()}
              >
                {previewFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </Button>}
              {needsImage
                ? character?.imageUrl
                  ? <Avatar c={{ name: character.name, image: character.imageUrl, hue: hueOf(character.id) }} className="h-full w-full text-8xl" />
                  : null
                : <div className="grid h-full place-items-center text-center text-neutral-500">
                  <span><Mic size={32} className="mx-auto mb-2 opacity-60" />{VOICE_LABEL[voiceState]}</span>
                </div>}
              {needsImage && <video ref={outputVideo} autoPlay muted playsInline className={`absolute inset-0 h-full w-full object-cover ${animationStatus === "ACTIVE" ? "" : "hidden"}`} />}
            </div>
          </div>
          <div className="grid gap-x-4 gap-y-2 px-1 text-[11px] sm:grid-cols-2 sm:text-xs">
            {mode !== "VOICE_CHANGER" && <p>Image animation: <b>{animationStatus}</b></p>}
            {mode !== "IMAGE_ANIMATION" && <p>Voice conversion: <b>{engineMode?.simulated && voiceState === "converting" ? "Mock test audio" : VOICE_LABEL[voiceState]}</b></p>}
            {mode !== "IMAGE_ANIMATION" && <p>Audio latency: <b>{stats.rttMs ? `${stats.rttMs} ms round trip (${stats.serverMs} ms processing)` : "—"}</b> · buffer {stats.bufferMs} ms · underruns {stats.underruns}</p>}
            {mode === "COMBINED" && <p>A/V startup offset: <b>{timingOffsetMs === null ? "Not available" : `${timingOffsetMs} ms; frame-level lip-sync is not implemented`}</b></p>}
            {engineMode?.simulated && needsVoice && <p className="text-amber-300 sm:col-span-2">{engineMode.message} Microphone speech is not converted.</p>}
            {animationStatus === "SIMULATED" && <p className="text-amber-300 sm:col-span-2">Mock animation is a static portrait preview; facial movement is not generated.</p>}
          </div>
        </section>

        <aside className="flex h-full flex-col gap-4 text-sm">
          {needsImage && <div className="card space-y-3 p-4">
            <label htmlFor="character" className="font-medium">Portrait</label>
            <select id="character" className="input" value={charId} disabled={active || busy} onChange={(event) => setCharId(event.target.value)}>
              <option value="">Select a portrait</option>
              {chars.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {character?.imageUrl && (
              <div className="aspect-video overflow-hidden rounded-lg border border-neutral-800 bg-neutral-950">
                <Avatar c={{ name: character.name, image: character.imageUrl, hue: hueOf(character.id) }} className="h-full w-full" />
              </div>
            )}
            <UploadZone compact label="Upload portrait (JPG, PNG, WebP ≤ 5 MB)" accept="image/jpeg,image/png,image/webp" onFile={(file) => void uploadPortrait(file)} />
          </div>}

          {needsVoice && <div className="card space-y-4 p-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label htmlFor="voice" className="mb-1 block text-xs text-neutral-400">Voice profile</label>
                <select id="voice" className="input" value={voiceId} disabled={active || busy} onChange={(event) => setVoiceId(event.target.value)}>
                  <option value="">Select a saved voice</option>
                  {voices.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.status.toLowerCase()})</option>)}
                  {mockMode && <option value="mock-simulated">Simulated test tone (mock)</option>}
                </select>
              </div>
              <div className="min-w-0">
                <label htmlFor="microphone" className="mb-1 block text-xs text-neutral-400">Microphone</label>
                <select id="microphone" className="input" value={micId} disabled={active || busy} onChange={(event) => setMicId(event.target.value)}>
                  <option value="">Default</option>
                  {mics.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <UploadZone compact label="Upload sample" accept="audio/*" onFile={(file) => file && void saveVoiceSample(file)} />
              <VoiceRecorder disabled={busy || active} onRecorded={(file) => void saveVoiceSample(file)} />
            </div>
            <div className="space-y-2 border-t border-neutral-800 pt-3">
              <p className="text-xs font-medium text-neutral-300">File-based voice conversion</p>
              <UploadZone compact label={sourceAudio ? sourceAudio.name : "Choose source recording (≤ 20 MB)"} accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/webm,audio/ogg" onFile={selectSourceAudio} />
              <Button type="button" className="w-full" disabled={busy || active || !sourceAudio || !voiceId || voiceId === "mock-simulated"} onClick={() => void convertRecording()}>
                {busy ? "Converting…" : "Convert recording"}
              </Button>
              {convertedAudioUrl && <audio className="w-full" controls src={convertedAudioUrl}>Your browser cannot play this WAV file.</audio>}
              <p className="text-[11px] text-neutral-500">Uses the selected profile’s uploaded sample as the reference. Source and reference are limited to 20 MB each; the inference service enforces duration limits.</p>
            </div>
            <Button type="button" variant="outline" disabled={!voiceActive} className="w-full" onClick={() => { const next = !muted; setMuted(next); if (voiceClient.current) voiceClient.current.muted = next; }}>
              {muted ? <MicOff size={14} /> : <Mic size={14} />}{muted ? "Unmute input" : "Mute input"}
            </Button>
          </div>}

          <label className="mt-auto flex gap-2 px-1 pt-2 text-xs text-neutral-300">
            <input type="checkbox" checked={consent} disabled={active || busy} onChange={(event) => setConsent(event.target.checked)} />
            I have permission to use the selected portrait and voice.
          </label>
          <div className="flex flex-wrap gap-3">
            {!active
              ? <Button className="w-full" disabled={busy} onClick={() => void startSession()}>{busy ? "Starting…" : mode === "COMBINED" ? "Start Session" : mode === "IMAGE_ANIMATION" ? "Start Animation" : "Start Voice Conversion"}</Button>
              : <Button variant="destructive" className="w-full" disabled={busy} onClick={() => void stopSession()}>{busy ? "Stopping…" : "Stop Session"}</Button>}
            {active && needsImage && animationActive && <Button variant="outline" className="w-full" disabled={busy} onClick={() => void stopAnimation()}>Stop animation only</Button>}
            {active && needsVoice && voiceActive && <Button variant="outline" className="w-full" disabled={busy} onClick={() => void stopVoice()}>Stop voice only</Button>}
          </div>
          {sessionId && <p className="break-all text-xs text-neutral-500">Shared session: {sessionId}</p>}
        </aside>
      </div>

      {uploadProgress !== null && <div className="h-1.5 rounded bg-neutral-800" role="progressbar" aria-valuenow={uploadProgress}>
        <div className="h-full rounded bg-accent" style={{ width: `${uploadProgress}%` }} />
      </div>}

    </main>
  );
}
