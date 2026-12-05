"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, Mic, MicOff, Play, Square, Upload } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { api, hueOf, uploadFile, uploadPrivateAudio } from "@/lib/client-api";
import { AnimationMicClient } from "@/lib/studio/animation-client";
import { SpeechClient, type SpeechConnectionState, type SpeechMetrics, type TranscriptResult } from "@/lib/studio/speech-client";
import type { ApiCharacter, ApiVoice } from "@/types";

type StudioMode = "IMAGE_ANIMATION" | "VOICE_CLONING" | "COMBINED_AVATAR";
type AnimationInput = "microphone" | "audio" | "script";
const MODES: Array<{ id: StudioMode; label: string; detail: string }> = [
  { id: "IMAGE_ANIMATION", label: "Image Animation", detail: "Animate a portrait from microphone, audio, or a script." },
  { id: "VOICE_CLONING", label: "Voice Cloning", detail: "Transcribe live speech and speak it with a selected clone." },
  { id: "COMBINED_AVATAR", label: "Combined Avatar", detail: "Generate cloned speech and drive portrait animation from its playback." },
];
const STATE_TEXT: Record<SpeechConnectionState, string> = {
  idle: "Idle", connecting: "Connecting", connected: "Connected", reconnecting: "Reconnecting",
  simulated: "Simulated (mock mode)", error: "Error", ended: "Ended",
};
const LANGUAGES = [
  ["en", "English (auto)"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["en-NG", "English (Nigeria test)"],
];
const EMPTY_METRICS: SpeechMetrics = {
  microphone: "idle", transcription: "idle", generation: "idle", network: "good",
  transcriptionLatencyMs: 0, generationLatencyMs: 0, endToEndLatencyMs: 0, playbackBufferMs: 0,
};

export default function Studio() {
  const [mode, setMode] = useState<StudioMode>("IMAGE_ANIMATION");
  const [characters, setCharacters] = useState<ApiCharacter[]>([]);
  const [voices, setVoices] = useState<ApiVoice[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphoneId, setMicrophoneId] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [userId, setUserId] = useState("");
  const [characterId, setCharacterId] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [imageFile, setImageFile] = useState<File>();
  const [imagePreview, setImagePreview] = useState("");
  const [characterName, setCharacterName] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [voiceSample, setVoiceSample] = useState<File>();
  const [voiceSampleAssetId, setVoiceSampleAssetId] = useState("");
  const [audioFile, setAudioFile] = useState<File>();
  const [inputMode, setInputMode] = useState<AnimationInput>("microphone");
  const [script, setScript] = useState("");
  const [language, setLanguage] = useState("en");
  const [endpointing, setEndpointing] = useState(500);
  const [keytermInput, setKeytermInput] = useState("");
  const [consent, setConsent] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [muted, setMuted] = useState(false);
  const [recordingSample, setRecordingSample] = useState(false);
  const [mockMode, setMockMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState("");
  const [animationStatus, setAnimationStatus] = useState("Not started");
  const [animationVideoUrl, setAnimationVideoUrl] = useState("");
  const [speechState, setSpeechState] = useState<SpeechConnectionState>("idle");
  const [metrics, setMetrics] = useState<SpeechMetrics>(EMPTY_METRICS);
  const [transcripts, setTranscripts] = useState<TranscriptResult[]>([]);
  const [mockText, setMockText] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const sessionIdRef = useRef("");
  const speechClientRef = useRef<SpeechClient>();
  const animationMicRef = useRef<AnimationMicClient>();
  const cameraRef = useRef<MediaStream>();
  const previewRef = useRef<HTMLVideoElement>(null);
  const animationRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<MediaRecorder>();
  const recordingStreamRef = useRef<MediaStream>();
  const recordingPartsRef = useRef<Blob[]>([]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const voiceInputRef = useRef<HTMLInputElement>(null);

  const character = characters.find((item) => item.id === characterId);
  const myVoices = voices.filter((item) => item.userId === userId);
  const readyVoices = myVoices.filter((item) => item.status === "READY");
  const selectedMode = MODES.find((item) => item.id === mode)!;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    setMicrophones(devices.filter((device) => device.kind === "audioinput"));
    setCameras(devices.filter((device) => device.kind === "videoinput"));
  }, []);

  useEffect(() => {
    Promise.all([
      api<ApiCharacter[]>("/api/characters"),
      api<ApiVoice[]>("/api/voices"),
      api<{ id: string }>("/api/me"),
      api<{ mode: "mock" | "real" }>("/api/integrations"),
    ]).then(([characterRows, voiceRows, user, integration]) => {
      setCharacters(characterRows);
      const defaultCharacter = characterRows.find((c) => c.imageUrl);
      setCharacterId(defaultCharacter?.id ?? "");
      setVoices(voiceRows);
      setUserId(user.id);
      setVoiceId(defaultCharacter?.defaultVoiceId ?? voiceRows.find((v) => v.userId === user.id && v.status === "READY")?.id ?? "");
      setMockMode(integration.mode === "mock");
    }).catch((e: Error) => setError(e.message));
    void refreshDevices();
    navigator.mediaDevices?.addEventListener("devicechange", refreshDevices);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", refreshDevices);
      void speechClientRef.current?.stop();
      void animationMicRef.current?.stop();
      cameraRef.current?.getTracks().forEach((track) => track.stop());
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [refreshDevices]);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);

  function chooseImage(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5_000_000) {
      setError("Choose a JPG, PNG, or WebP portrait under 5 MB.");
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setError("");
  }

  function chooseAudio(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("audio/") || file.size > 20_000_000) {
      setError("Choose an audio file under 20 MB.");
      return;
    }
    setAudioFile(file);
    setError("");
  }

  async function uploadSample(file: File) {
    if (!consent) throw new Error("Confirm you have permission to clone this voice.");
    setBusy(true);
    try {
      const assetId = await uploadPrivateAudio(file, setUploadProgress);
      setVoiceSample(file);
      setVoiceSampleAssetId(assetId);
      setVoiceName((name) => name || file.name.replace(/\.[^.]+$/, "").slice(0, 80));
      setError("");
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  async function toggleSampleRecording() {
    if (recordingSample) {
      recorderRef.current?.stop();
      setRecordingSample(false);
      return;
    }
    if (!consent) {
      setError("Confirm you have permission to clone this voice before recording.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recordingPartsRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) recordingPartsRef.current.push(event.data); };
      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(recordingPartsRef.current, { type });
        const extension = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `voice-sample.${extension}`, { type });
        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = undefined;
        if (file.size) void uploadSample(file).catch((e: Error) => setError(e.message));
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecordingSample(true);
    } catch {
      setError("Microphone permission was denied or recording is unavailable.");
    }
  }

  async function createClone() {
    if (!voiceName.trim()) return setError("Enter a name for the voice clone.");
    if (!consent) return setError("Confirm you have permission to use this voice.");
    if (!mockMode && !voiceSampleAssetId) return setError("Upload or record a voice sample first.");
    setBusy(true);
    setError("");
    try {
      const voice = await api<ApiVoice>("/api/voices", {
        method: "POST",
        body: JSON.stringify({ name: voiceName.trim(), sampleAssetId: voiceSampleAssetId || undefined, language: "en", consent: true }),
      });
      setVoices((items) => [voice, ...items]);
      setVoiceId(voice.id);
      setVoiceSampleAssetId("");
      setVoiceSample(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeVoice(id: string) {
    setBusy(true);
    try {
      await api(`/api/voices/${id}`, { method: "DELETE" });
      setVoices((items) => items.filter((voice) => voice.id !== id));
      if (voiceId === id) setVoiceId("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function ensureCharacter() {
    if (!imageFile && character?.imageUrl) return character.id;
    if (!imageFile) throw new Error("Upload a portrait or select a character with an image.");
    if (!consent) throw new Error("Confirm you have permission to use this portrait.");
    const imageUrl = await uploadFile(imageFile, "IMAGE", setUploadProgress);
    const saved = await api<ApiCharacter>("/api/characters", {
      method: "POST",
      body: JSON.stringify({
        name: characterName.trim() || imageFile.name.replace(/\.[^.]+$/, "").slice(0, 80) || "Studio portrait",
        imageUrl,
        defaultVoiceId: voices.find((v) => v.id === voiceId && v.userId === userId)?.id,
        consent: true,
      }),
    });
    setCharacters((items) => [saved, ...items]);
    setCharacterId(saved.id);
    setImageFile(undefined);
    return saved.id;
  }

  function createSpeechClient(sessionId: string, speechMode: "VOICE_CLONING" | "COMBINED_AVATAR") {
    const client = new SpeechClient({
      voiceId,
      language,
      keyterms: keytermInput.split(",").map((term) => term.trim()).filter(Boolean),
      endpointing,
      mode: speechMode,
      studioSessionId: sessionId,
      onState: setSpeechState,
      onTranscript: (result) => setTranscripts((items) => [...items.slice(-39), result]),
      onMetrics: setMetrics,
      onError: setError,
    });
    speechClientRef.current = client;
    return client;
  }

  async function startStudio() {
    if (active || busy) return;
    setError("");
    setBusy(true);
    setTranscripts([]);
    setMetrics(EMPTY_METRICS);
    setAnimationStatus("Connecting");
    try {
      const needsAnimation = mode !== "VOICE_CLONING";
      const needsVoice = mode !== "IMAGE_ANIMATION";
      if (needsAnimation && !consent) throw new Error("Confirm you are authorized to use this portrait.");
      if (needsVoice && !voiceId) throw new Error("Create or select one of your voice clones.");
      const selectedCharacterId = needsAnimation ? await ensureCharacter() : undefined;
      if (mode === "IMAGE_ANIMATION" && inputMode === "audio" && !audioFile) throw new Error("Choose an audio file to animate.");
      if (mode === "IMAGE_ANIMATION" && inputMode === "script" && !script.trim()) throw new Error("Enter a script for animation.");

      let audioAssetId: string | undefined;
      if (mode === "IMAGE_ANIMATION" && inputMode === "audio" && audioFile) {
        audioAssetId = await uploadPrivateAudio(audioFile, setUploadProgress);
      }
      const session = await api<{ id: string }>("/api/studio/sessions", {
        method: "POST",
        body: JSON.stringify({
          mode,
          characterId: selectedCharacterId,
          voiceId: needsVoice ? voiceId : undefined,
          language,
          endpointing,
          keyterms: keytermInput.split(",").map((term) => term.trim()).filter(Boolean),
        }),
      });
      sessionIdRef.current = session.id;
      if (needsAnimation) {
        const animation = await api<{ provider: string; simulated: boolean; videoStreamUrl?: string; message: string }>("/api/studio/animation", {
          method: "POST",
          body: JSON.stringify({
            studioSessionId: session.id,
            characterId: selectedCharacterId,
            inputMode: mode === "COMBINED_AVATAR" ? "generated" : inputMode,
            audioAssetId,
            script: mode === "IMAGE_ANIMATION" && inputMode === "script" ? script : undefined,
          }),
        });
        setAnimationStatus(`${animation.message}${animation.simulated ? " (simulated)" : ""}`);
        setAnimationVideoUrl(animation.videoStreamUrl ?? "");
      } else {
        setAnimationStatus("Not used in audio-only mode");
      }
      setActive(true);
      if (mode === "IMAGE_ANIMATION") {
        if (inputMode === "microphone") {
          const client = new AnimationMicClient(session.id, setError);
          animationMicRef.current = client;
          await client.start(microphoneId || undefined);
          setAnimationStatus(mockMode ? "Mock: no portrait movement" : "Microphone input connected");
        }
      } else {
        await createSpeechClient(session.id, mode).start(microphoneId || undefined);
      }
    } catch (e) {
      setError((e as Error).message || "Could not start Studio.");
      const sessionId = sessionIdRef.current;
      if (sessionId) {
        await api(`/api/studio/sessions/${sessionId}`, { method: "POST", body: JSON.stringify({}) }).catch(() => undefined);
      }
      sessionIdRef.current = "";
      await speechClientRef.current?.stop();
      await animationMicRef.current?.stop();
      setActive(false);
      setSpeechState("error");
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  async function stopStudio() {
    const sessionId = sessionIdRef.current;
    await speechClientRef.current?.stop();
    await animationMicRef.current?.stop();
    speechClientRef.current = undefined;
    animationMicRef.current = undefined;
    if (sessionId) {
      await api(`/api/studio/sessions/${sessionId}`, {
        method: "POST",
        body: JSON.stringify({
          avgLatencyMs: metrics.endToEndLatencyMs,
          transcriptionLatencyMs: metrics.transcriptionLatencyMs,
          generationLatencyMs: metrics.generationLatencyMs,
          endToEndLatencyMs: metrics.endToEndLatencyMs,
          liveVoice: voiceId || undefined,
        }),
      }).catch((e: Error) => setError(e.message));
    }
    sessionIdRef.current = "";
    setActive(false);
    setAnimationStatus("Not started");
    setAnimationVideoUrl("");
  }

  async function toggleCamera() {
    if (cameraOn) {
      cameraRef.current?.getTracks().forEach((track) => track.stop());
      cameraRef.current = undefined;
      setCameraOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: cameraId ? { deviceId: { exact: cameraId } } : true, audio: false });
      cameraRef.current = stream;
      if (previewRef.current) previewRef.current.srcObject = stream;
      setCameraOn(true);
      void refreshDevices();
    } catch {
      setError("Camera permission was denied or no camera was found.");
    }
  }

  async function submitMockText() {
    const text = mockText.trim();
    if (!text) return;
    setMockText("");
    setTranscripts((items) => [...items.slice(-39), { sequence: items.length + 1, text, isFinal: true }]);
    await speechClientRef.current?.submitText(text);
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <header className="flex items-center justify-between">
        <div><h1 className="text-2xl font-semibold">Avatara Studio</h1><p className="mt-1 text-sm text-neutral-400">Independent image, voice, and combined workflows</p></div>
        <Link href="/dashboard" className="text-sm text-neutral-400">← Dashboard</Link>
      </header>
      {mockMode && <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-300">Development mock mode: generated audio and animation status are simulated; no provider conversion is claimed.</p>}
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      <nav className="grid gap-3 md:grid-cols-3" aria-label="Studio modes">
        {MODES.map((item) => <button key={item.id} type="button" disabled={active} onClick={() => setMode(item.id)} aria-pressed={mode === item.id}
          className={`card text-left transition ${mode === item.id ? "border-accent" : "hover:border-neutral-600"}`}>
          <span className="font-medium">{item.label}</span><span className="mt-1 block text-xs text-neutral-400">{item.detail}</span>
        </button>)}
      </nav>

      <section className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {mode !== "VOICE_CLONING" && <div className="card space-y-3">
            <h2 className="font-medium">Portrait and image animation</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">Character
                <select className="input mt-1" value={characterId} disabled={active} onChange={(e) => {
                  setCharacterId(e.target.value);
                  setImageFile(undefined);
                  if (imagePreview) URL.revokeObjectURL(imagePreview);
                  setImagePreview("");
                  const selected = characters.find((item) => item.id === e.target.value);
                  if (selected?.defaultVoiceId) setVoiceId(selected.defaultVoiceId);
                }}>
                  <option value="">Select a portrait</option>
                  {characters.map((item) => <option key={item.id} value={item.id}>{item.name}{item.imageUrl ? "" : " (no portrait)"}</option>)}
                </select>
              </label>
              <label className="text-sm">Portrait name
                <input className="input mt-1" value={characterName} onChange={(e) => setCharacterName(e.target.value)} placeholder="New portrait name" disabled={active} />
              </label>
            </div>
            <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => chooseImage(e.target.files?.[0])} />
            <Button variant="outline" disabled={active} onClick={() => imageInputRef.current?.click()}><Upload size={14} />{imageFile ? imageFile.name : "Upload a portrait image"}</Button>
            {(imagePreview || character?.imageUrl) && <div className="relative aspect-video overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950">
              <img src={imagePreview || character?.imageUrl || ""} alt="Selected portrait" className="h-full w-full object-contain" />
              {animationVideoUrl && <video ref={animationRef} src={animationVideoUrl} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-cover" />}
            </div>}
            <p className="text-xs text-neutral-500">A real animated output requires a configured animation worker. Without one, this remains a static portrait.</p>
            {mode === "IMAGE_ANIMATION" && <div className="space-y-3 border-t border-neutral-800 pt-3">
              <label className="text-sm">Animation driver
                <select className="input mt-1" value={inputMode} disabled={active} onChange={(e) => setInputMode(e.target.value as AnimationInput)}>
                  <option value="microphone">Live microphone</option><option value="audio">Uploaded audio</option><option value="script">Script (provider-supported)</option>
                </select>
              </label>
              {inputMode === "audio" && <>
                <input ref={audioInputRef} type="file" accept="audio/*" hidden onChange={(e) => chooseAudio(e.target.files?.[0])} />
                <Button variant="outline" disabled={active} onClick={() => audioInputRef.current?.click()}><Upload size={14} />{audioFile?.name ?? "Choose audio file"}</Button>
              </>}
              {inputMode === "script" && <textarea className="input min-h-28" value={script} disabled={active} maxLength={5000} onChange={(e) => setScript(e.target.value)} placeholder="Enter text for a provider that supports script-driven animation." />}
            </div>}
          </div>}

          {mode !== "IMAGE_ANIMATION" && <div className="card space-y-3">
            <div className="flex items-center justify-between"><h2 className="font-medium">Voice clones</h2><span className="text-xs text-neutral-500">{readyVoices.length} ready</span></div>
            <label className="text-sm">Selected voice
              <select className="input mt-1" value={voiceId} disabled={active} onChange={(e) => setVoiceId(e.target.value)}>
                <option value="">Select a voice clone</option>
                {readyVoices.map((item) => <option key={item.id} value={item.id}>{item.name}{item.provider === "mock" ? " (simulated)" : ""}</option>)}
              </select>
            </label>
            {readyVoices.map((item) => <div key={item.id} className="flex items-center justify-between rounded-lg border border-neutral-800 px-3 py-2 text-sm">
              <span>{item.name} · {item.provider === "mock" ? "Simulated" : "Ready"}</span>
              <div className="flex gap-2"><button className="text-accent hover:underline" disabled={active} onClick={() => setVoiceId(item.id)}>Select</button>
                <button className="text-red-300 hover:underline" disabled={busy || active} onClick={() => void removeVoice(item.id)}>Delete</button></div>
            </div>)}
            <div className="space-y-2 border-t border-neutral-800 pt-3">
              <label className="text-sm">New clone name<input className="input mt-1" value={voiceName} disabled={active} onChange={(e) => setVoiceName(e.target.value)} placeholder="My voice" /></label>
              <div className="flex flex-wrap gap-2">
                <input ref={voiceInputRef} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadSample(f).catch((err: Error) => setError(err.message)); }} />
                <Button variant="outline" disabled={busy || active} onClick={() => voiceInputRef.current?.click()}><Upload size={14} />{voiceSample?.name ?? "Upload sample"}</Button>
                <Button variant="outline" disabled={busy || active} onClick={() => void toggleSampleRecording()}><Mic size={14} />{recordingSample ? "Stop recording" : "Record sample"}</Button>
                <Button disabled={busy || active || (!mockMode && !voiceSampleAssetId)} onClick={() => void createClone()}>{busy ? "Creating…" : mockMode ? "Create simulated clone" : "Create voice clone"}</Button>
              </div>
              {mockMode && <p className="text-xs text-amber-300">Mock clones generate a tone, not a copy of the recorded voice.</p>}
              {voiceSample && <p className="text-xs text-neutral-500">Private sample staged for this clone: {voiceSample.name}</p>}
            </div>
          </div>}

          {mode === "IMAGE_ANIMATION" && <div className="card space-y-3">
            <h2 className="font-medium">Camera and microphone devices</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void toggleCamera()}>{cameraOn ? <CameraOff size={14} /> : <Camera size={14} />}{cameraOn ? "Stop camera preview" : "Select camera preview"}</Button>
              <span className="self-center text-xs text-neutral-500">The selected microphone is only forwarded to the animation provider, never to speaker playback.</span>
            </div>
            <label className="block text-sm">Camera device
              <select className="input mt-1" value={cameraId} disabled={active || cameraOn} onChange={(e) => setCameraId(e.target.value)}>
                <option value="">Default camera</option>{cameras.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera"}</option>)}
              </select>
            </label>
            <label className="block text-sm">Microphone device
              <select className="input mt-1" value={microphoneId} disabled={active} onChange={(e) => setMicrophoneId(e.target.value)}>
                <option value="">Default microphone</option>{microphones.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>)}
              </select>
            </label>
            <video ref={previewRef} autoPlay muted playsInline className={`aspect-video w-full rounded-lg bg-black object-cover ${cameraOn ? "" : "hidden"}`} />
          </div>}

          <div className="card grid gap-3 text-sm sm:grid-cols-2">
            <p>Microphone: <b>{metrics.microphone}</b></p>
            <p>Transcription: <b>{STATE_TEXT[speechState]}</b></p>
            <p>Voice generation: <b>{metrics.generation}</b></p>
            <p>Animation: <b>{animationStatus}</b></p>
            <p>Network: <b>{metrics.network}</b></p>
            <p>Transcription latency: <b>{metrics.transcriptionLatencyMs || "—"}{metrics.transcriptionLatencyMs ? " ms" : ""}</b></p>
            <p>Voice generation latency: <b>{metrics.generationLatencyMs || "—"}{metrics.generationLatencyMs ? " ms" : ""}</b></p>
            <p>First output after final transcript: <b>{metrics.endToEndLatencyMs || "—"}{metrics.endToEndLatencyMs ? " ms" : ""}</b></p>
            <p>Playback buffer: <b>{metrics.playbackBufferMs} ms</b></p>
            <p>Reconnection: <b>{speechState === "reconnecting" ? "In progress" : "—"}</b></p>
          </div>
          {mode !== "IMAGE_ANIMATION" && <div className="card max-h-56 space-y-2 overflow-auto text-sm">
            <h2 className="font-medium">Transcription (interim and finalized)</h2>
            {transcripts.length === 0 ? <p className="text-neutral-500">No transcript received yet.</p> : transcripts.map((result) =>
              <p key={`${result.sequence}-${result.text}`} className={result.isFinal ? "text-neutral-200" : "text-neutral-500 italic"}>
                {result.text}{result.isFinal ? "" : " …"}{result.speechFinal && <span className="ml-2 text-xs text-emerald-400">utterance final</span>}{result.confidence != null && <span className="ml-2 text-xs text-neutral-500">{Math.round(result.confidence * 100)}%</span>}
                {!!result.words?.length && <span className="ml-2 text-xs text-neutral-600" title={result.words.map((word) => `${word.word} ${word.start.toFixed(2)}–${word.end.toFixed(2)}s (${word.confidence.toFixed(2)})`).join("; ")}>word timing available</span>}
              </p>)}
          </div>}
        </div>

        <aside className="space-y-4">
          {mode !== "IMAGE_ANIMATION" && <div className="card space-y-3 text-sm">
            <h2 className="font-medium">Speech configuration</h2>
            <label>Language
              <select className="input mt-1" value={language} disabled={active} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
            {language === "en-NG" && <p className="text-xs text-amber-300">Nigerian English is exposed for provider testing; Deepgram account/model support must be verified.</p>}
            <label>Endpointing (ms)
              <input className="input mt-1" type="number" min={100} max={2000} step={50} value={endpointing} disabled={active} onChange={(e) => setEndpointing(Number(e.target.value))} />
            </label>
            <label>Deepgram keyterms (comma separated)
              <input className="input mt-1" value={keytermInput} disabled={active} onChange={(e) => setKeytermInput(e.target.value)} placeholder="Names and custom vocabulary" />
            </label>
            <label>Microphone
              <select className="input mt-1" value={microphoneId} disabled={active} onChange={(e) => setMicrophoneId(e.target.value)}>
                <option value="">Default microphone</option>
                {microphones.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>)}
              </select>
            </label>
            <Button variant="outline" disabled={!active} onClick={() => { const next = !muted; setMuted(next); speechClientRef.current?.mute(next); }}>
              {muted ? <MicOff size={14} /> : <Mic size={14} />}{muted ? "Unmute microphone" : "Mute microphone"}
            </Button>
          </div>}
          {mockMode && mode !== "IMAGE_ANIMATION" && <div className="card space-y-2 text-sm">
            <label>Mock finalized text
              <textarea className="input mt-1 min-h-20" value={mockText} disabled={!active} onChange={(e) => setMockText(e.target.value)} placeholder="Submit text to exercise the mock speech queue." />
            </label>
            <Button variant="outline" disabled={!active || !mockText.trim()} onClick={() => void submitMockText()}>Generate simulated output</Button>
          </div>}
          <label className="card flex items-start gap-2 text-sm text-neutral-300">
            <input type="checkbox" className="mt-1" checked={consent} disabled={active} onChange={(e) => setConsent(e.target.checked)} />
            I have permission to use this portrait and voice sample.
          </label>
          {uploadProgress !== null && <div className="h-1.5 rounded bg-neutral-800" role="progressbar" aria-valuenow={uploadProgress}><div className="h-full rounded bg-accent" style={{ width: `${uploadProgress}%` }} /></div>}
          <div className="flex gap-2">
            {active ? <Button variant="destructive" onClick={() => void stopStudio()}><Square size={14} />Stop session</Button> : <Button disabled={busy} onClick={() => void startStudio()}><Play size={14} />{busy ? "Starting…" : `Start ${selectedMode.label}`}</Button>}
          </div>
          <section className="card text-sm">
            <h2 className="mb-2 font-medium">OBS routing</h2>
            <p className="text-neutral-400">Capture the Studio browser output in OBS. Use OBS Virtual Camera for video and a virtual audio device or desktop bridge for generated audio. Browsers cannot create system-wide virtual devices.</p>
            <p className="mt-2 text-xs text-neutral-500">Voice Cloning is audio-only; Image Animation is animation-only; Combined Avatar sends generated playback audio and its presentation timestamp to the animation worker. The original microphone is never sent to cloned-audio playback.</p>
          </section>
          {readyVoices.length > 0 && <Button variant="outline" disabled={busy || active} onClick={() => {
            const voice = readyVoices.find((item) => item.id === voiceId);
            if (!voice) return setError("Select a voice clone to preview.");
            void previewVoice(voice.id).catch((e: Error) => setError(e.message));
          }}>Preview selected voice</Button>}
        </aside>
      </section>
    </main>
  );
}

async function previewVoice(voiceId: string) {
  const response = await fetch("/api/voice/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voiceId, text: "This is a short preview of the selected voice.", sequence: Date.now(), language: "en" }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(data.error ?? "Could not preview this voice.");
  }
  const audioContext = new AudioContext();
  const responseType = response.headers.get("content-type") ?? "";
  if (responseType.includes("application/json")) {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const now = audioContext.currentTime;
    oscillator.frequency.value = 190;
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.6);
    await new Promise((resolve) => setTimeout(resolve, 700));
    await audioContext.close();
    return;
  }
  if (!response.body) {
    await audioContext.close();
    throw new Error("Speech preview stream is unavailable.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let nextTime = audioContext.currentTime + 0.05;
  const play = (bytes: Uint8Array) => {
    const count = Math.floor(bytes.length / 2);
    const buffer = audioContext.createBuffer(1, count, 24000);
    const samples = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < count; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.start(nextTime);
    nextTime += buffer.duration;
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as { type?: string; data?: string; message?: string };
        if (event.type === "error") throw new Error(event.message ?? "Voice preview failed.");
        if (event.type === "chunk" && event.data) play(Uint8Array.from(atob(event.data), (c) => c.charCodeAt(0)));
      }
      if (done) break;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(100, (nextTime - audioContext.currentTime) * 1000)));
  } finally {
    reader.releaseLock();
    await audioContext.close();
  }
}
