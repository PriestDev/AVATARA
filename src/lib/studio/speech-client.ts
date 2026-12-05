export type SpeechConnectionState = "idle" | "connecting" | "connected" | "reconnecting" | "simulated" | "error" | "ended";
export interface SpeechMetrics {
  microphone: "idle" | "requesting" | "on" | "muted" | "disconnected";
  transcription: SpeechConnectionState;
  generation: "idle" | "generating" | "playing" | "simulated" | "error";
  network: "good" | "offline" | "reconnecting";
  transcriptionLatencyMs: number;
  generationLatencyMs: number;
  endToEndLatencyMs: number;
  playbackBufferMs: number;
}
export interface TranscriptResult {
  sequence: number;
  text: string;
  isFinal: boolean;
  speechFinal?: boolean;
  confidence?: number;
  words?: Array<{ word: string; start: number; end: number; confidence: number }>;
}
interface SpeechClientOptions {
  voiceId: string;
  language: string;
  keyterms: string[];
  endpointing: number;
  mode: "VOICE_CLONING" | "COMBINED_AVATAR";
  studioSessionId: string;
  onState: (state: SpeechConnectionState) => void;
  onTranscript: (result: TranscriptResult) => void;
  onMetrics: (metrics: SpeechMetrics) => void;
  onError: (message: string) => void;
}
interface AudioPacket { buffer: ArrayBuffer; capturedAt: number }
interface SpeechSegment { sequence: number; text: string; finalizedAt: number }
interface DeepgramResult {
  type?: string;
  is_final?: boolean;
  speech_final?: boolean;
  start?: number;
  duration?: number;
  channel?: { alternatives?: Array<{ transcript?: string; confidence?: number; words?: Array<{ word: string; start: number; end: number; confidence: number }> }> };
}

const INPUT_RATE = 16000;
const INPUT_CHUNK = 1600;
const MAX_INPUT_PACKETS = 30;
const MAX_SEGMENTS = 12;
const AUDIO_RATE = 24000;

export class SpeechClient {
  private socket?: WebSocket;
  private captureContext?: AudioContext;
  private playbackContext?: AudioContext;
  private mic?: MediaStream;
  private captureNode?: AudioWorkletNode;
  private nextPlaybackTime = 0;
  private micPackets: AudioPacket[] = [];
  private speechQueue: SpeechSegment[] = [];
  private seenSegments = new Set<string>();
  private sequence = 0;
  private retryCount = 0;
  private stopped = false;
  private processing = false;
  private connecting = false;
  private latestInputAt = 0;
  private transcriptionSessionStartedAt = 0;
  private firstAudioAt = 0;
  private playbackActive = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private activeTtsController?: AbortController;
  private reconnectAttempt = 0;
  private simulated = false;
  private metrics: SpeechMetrics = {
    microphone: "requesting",
    transcription: "idle",
    generation: "idle",
    network: "good",
    transcriptionLatencyMs: 0,
    generationLatencyMs: 0,
    endToEndLatencyMs: 0,
    playbackBufferMs: 0,
  };

  constructor(private readonly options: SpeechClientOptions) {}

  async start(micId?: string) {
    this.options.onState("connecting");
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: micId ? { exact: micId } : undefined,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.metrics.microphone = "on";
      this.mic.getAudioTracks()[0].onended = () => {
        this.metrics.microphone = "disconnected";
        this.emitMetrics();
        this.options.onError("Microphone disconnected.");
        void this.stop();
      };
      this.captureContext = new AudioContext({ sampleRate: INPUT_RATE, latencyHint: "interactive" });
      this.playbackContext = new AudioContext({ latencyHint: "interactive" });
      await Promise.all([
        this.captureContext.audioWorklet.addModule("/worklets/capture.js"),
        this.playbackContext.audioWorklet.addModule("/worklets/player.js"),
      ]);
      const capture = new AudioWorkletNode(this.captureContext, "capture", {
        processorOptions: { chunk: INPUT_CHUNK },
      });
      const silence = this.captureContext.createGain();
      silence.gain.value = 0;
      this.captureContext.createMediaStreamSource(this.mic).connect(capture);
      capture.connect(silence).connect(this.captureContext.destination);
      capture.port.onmessage = (event: MessageEvent<ArrayBuffer>) => this.onMicrophonePacket(event.data);
      this.captureNode = capture;
      window.addEventListener("offline", this.onOffline);
      window.addEventListener("online", this.onOnline);
      await this.connect();
    } catch (e) {
      this.metrics.microphone = "disconnected";
      this.metrics.transcription = "error";
      this.emitMetrics();
      this.options.onState("error");
      this.options.onError(e instanceof Error ? e.message : "Could not start voice processing.");
      throw e;
    }
  }

  private onOffline = () => {
    this.metrics.network = "offline";
    this.micPackets = [];
    this.speechQueue = [];
    this.activeTtsController?.abort();
    this.emitMetrics();
    this.options.onError("Network disconnected. Recent queued speech was discarded.");
  };

  private onOnline = () => {
    if (this.stopped || this.simulated) return;
    this.metrics.network = "reconnecting";
    this.emitMetrics();
    void this.connect();
  };

  private async connect() {
    if (this.stopped || this.simulated || this.connecting) return;
    this.connecting = true;
    this.metrics.transcription = this.reconnectAttempt ? "reconnecting" : "connecting";
    this.metrics.network = this.reconnectAttempt ? "reconnecting" : (navigator.onLine ? "good" : "offline");
    this.options.onState(this.reconnectAttempt ? "reconnecting" : "connecting");
    this.emitMetrics();
    try {
      const response = await fetch("/api/deepgram/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: this.options.language,
          endpointing: this.options.endpointing,
          keyterms: this.options.keyterms,
        }),
      });
      const ticket = await response.json() as { error?: string; provider?: string; temporaryKey?: string; websocketUrl?: string };
      if (!response.ok) throw new Error(ticket.error ?? "Could not authorize transcription.");
      if (ticket.provider === "mock") {
        this.connecting = false;
        this.simulated = true;
        this.metrics.transcription = "simulated";
        this.metrics.generation = "simulated";
        this.options.onState("simulated");
        this.emitMetrics();
        return;
      }
      if (!ticket.temporaryKey || !ticket.websocketUrl) throw new Error("Deepgram returned an invalid session ticket.");
      const query = new URLSearchParams({
        model: "nova-3",
        language: this.options.language,
        interim_results: "true",
        encoding: "linear16",
        sample_rate: String(INPUT_RATE),
        channels: "1",
        endpointing: String(this.options.endpointing),
        punctuate: "false",
      });
      for (const term of this.options.keyterms) query.append("keyterm", term);
      const ws = new WebSocket(`${ticket.websocketUrl}?${query.toString()}`, ["bearer", ticket.temporaryKey]);
      this.connecting = false;
      this.socket = ws;
      ws.onopen = () => {
        this.retryCount = 0;
        this.reconnectAttempt = 0;
        this.transcriptionSessionStartedAt = Date.now();
        this.metrics.transcription = "connected";
        this.metrics.network = "good";
        this.options.onState("connected");
        this.emitMetrics();
        this.flushMicrophonePackets();
      };
      ws.onmessage = (event) => {
        try { this.onTranscriptMessage(JSON.parse(String(event.data)) as DeepgramResult); }
        catch { this.options.onError("Received an invalid transcription response."); }
      };
      ws.onerror = () => {
        this.metrics.network = "reconnecting";
        this.emitMetrics();
      };
      ws.onclose = () => {
        if (this.stopped) return;
        this.metrics.transcription = "reconnecting";
        this.metrics.network = navigator.onLine ? "reconnecting" : "offline";
        this.options.onState("reconnecting");
        this.emitMetrics();
        this.scheduleReconnect();
      };
    } catch (e) {
      this.connecting = false;
      this.options.onError(e instanceof Error ? e.message : "Transcription connection failed.");
      this.metrics.transcription = "reconnecting";
      this.metrics.network = navigator.onLine ? "reconnecting" : "offline";
      this.emitMetrics();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    if (++this.retryCount > 5) {
      this.metrics.transcription = "error";
      this.options.onState("error");
      this.options.onError("Transcription reconnect attempts were exhausted.");
      this.emitMetrics();
      return;
    }
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.stopped && navigator.onLine) void this.connect();
    }, Math.min(8000, 500 * (2 ** (this.retryCount - 1))));
  }

  private onMicrophonePacket(buffer: ArrayBuffer) {
    this.latestInputAt = Date.now();
    if (this.simulated || this.stopped) return;
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(buffer);
      return;
    }
    this.micPackets.push({ buffer, capturedAt: this.latestInputAt });
    while (this.micPackets.length > MAX_INPUT_PACKETS) this.micPackets.shift();
  }

  private flushMicrophonePackets() {
    const now = Date.now();
    for (const packet of this.micPackets) {
      if (now - packet.capturedAt <= 3000 && this.socket?.readyState === WebSocket.OPEN) this.socket.send(packet.buffer);
    }
    this.micPackets = [];
  }

  private onTranscriptMessage(message: DeepgramResult) {
    if (message.type !== "Results") return;
    const alternative = message.channel?.alternatives?.[0];
    const text = alternative?.transcript?.trim() ?? "";
    if (!text) return;
    const isFinal = message.is_final === true;
    const sequence = ++this.sequence;
    this.options.onTranscript({
      sequence,
      text,
      isFinal,
      speechFinal: message.speech_final === true,
      confidence: alternative?.confidence,
      words: alternative?.words,
    });
    if (!isFinal) return;
    const dedupeKey = `${Math.round((message.start ?? 0) * 1000)}:${text}`;
    if (this.seenSegments.has(dedupeKey)) return;
    this.seenSegments.add(dedupeKey);
    if (this.seenSegments.size > 512) this.seenSegments.clear();
    const finalizedAt = Date.now();
    const estimatedAudioEnd = message.start != null && this.transcriptionSessionStartedAt
      ? this.transcriptionSessionStartedAt + (message.start + (message.duration ?? 0)) * 1000
      : this.latestInputAt;
    this.metrics.transcriptionLatencyMs = estimatedAudioEnd ? Math.max(0, finalizedAt - estimatedAudioEnd) : 0;
    this.enqueueSpeech({ sequence, text, finalizedAt });
    this.emitMetrics();
  }

  private enqueueSpeech(segment: SpeechSegment) {
    if (this.speechQueue.length >= MAX_SEGMENTS) {
      this.options.onError("Speech output is behind. A finalized segment was dropped instead of replaying stale audio.");
      return;
    }
    this.speechQueue.push(segment);
    void this.pumpSpeechQueue();
  }

  private async pumpSpeechQueue() {
    if (this.processing || this.stopped) return;
    this.processing = true;
    try {
      while (this.speechQueue.length && !this.stopped) {
        const segment = this.speechQueue.shift()!;
        if (Date.now() - segment.finalizedAt > 6000) continue;
        try {
          await this.synthesize(segment);
        } catch (e) {
          if (this.stopped || !navigator.onLine) continue;
          this.metrics.generation = "error";
          this.options.onError(e instanceof Error ? e.message : "Speech generation failed.");
          this.emitMetrics();
        }
      }
    } finally {
      this.processing = false;
    }
  }

  private async synthesize(segment: SpeechSegment) {
    const startedAt = Date.now();
    const controller = new AbortController();
    this.activeTtsController = controller;
    this.metrics.generation = "generating";
    this.emitMetrics();
    try {
      const response = await fetch("/api/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voiceId: this.options.voiceId, text: segment.text, sequence: segment.sequence, language: "en" }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(error.error ?? "Speech generation failed.");
      }
      const isJson = response.headers.get("content-type")?.includes("application/json");
      const result = isJson ? await response.json().catch(() => null) as { simulated?: boolean } | null : null;
      if (Date.now() - segment.finalizedAt > 6000) return;
      if (result?.simulated) {
        this.metrics.generation = "simulated";
        this.metrics.generationLatencyMs = Date.now() - startedAt;
        this.playMockTone(segment);
        return;
      }
      const stream = response.body;
      if (!stream) throw new Error("Cartesia did not return a streaming response.");
      const reader = stream.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      let firstChunk = true;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (Date.now() - segment.finalizedAt > 6000) {
            await reader.cancel();
            break;
          }
          pending += decoder.decode(value, { stream: !done });
          const lines = pending.split("\n");
          pending = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as { type?: string; data?: string; sequence?: number; message?: string };
            if (event.sequence !== segment.sequence) continue;
            if (event.type === "error") throw new Error(event.message ?? "Speech generation failed.");
            if (event.type !== "chunk" || !event.data) continue;
            const audio = Uint8Array.from(atob(event.data), (c) => c.charCodeAt(0));
            if (firstChunk) {
              firstChunk = false;
              this.metrics.generationLatencyMs = Date.now() - startedAt;
              this.firstAudioAt = Date.now();
              this.metrics.endToEndLatencyMs = Math.max(0, this.firstAudioAt - segment.finalizedAt);
              this.metrics.generation = "playing";
              this.emitMetrics();
            }
            this.scheduleAudio(audio, segment.sequence);
          }
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }
    } finally {
      if (this.activeTtsController === controller) this.activeTtsController = undefined;
    }
    this.metrics.generation = this.playbackActive ? "playing" : "idle";
    this.emitMetrics();
  }

  private scheduleAudio(bytes: Uint8Array, sequence: number) {
    const context = this.playbackContext;
    if (!context || this.stopped) return;
    const sampleCount = Math.floor(bytes.byteLength / 2);
    const buffer = context.createBuffer(1, sampleCount, AUDIO_RATE);
    const samples = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < sampleCount; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const startAt = Math.max(context.currentTime + 0.18, this.nextPlaybackTime);
    this.nextPlaybackTime = startAt + buffer.duration;
    this.playbackActive++;
    this.metrics.playbackBufferMs = Math.round(Math.max(0, this.nextPlaybackTime - context.currentTime) * 1000);
    source.onended = () => {
      this.playbackActive = Math.max(0, this.playbackActive - 1);
      this.metrics.generation = this.playbackActive ? "playing" : "idle";
      this.metrics.playbackBufferMs = Math.round(Math.max(0, this.nextPlaybackTime - context.currentTime) * 1000);
      this.emitMetrics();
    };
    source.start(startAt);
    if (this.options.mode === "COMBINED_AVATAR") {
      const playbackAt = Math.round(performance.timeOrigin + (performance.now() + (startAt - context.currentTime) * 1000));
      void fetch("/api/studio/animation/audio", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Studio-Session-Id": this.options.studioSessionId,
          "X-Audio-Sequence": String(sequence),
          "X-Playback-At": String(playbackAt),
        },
        body: (() => { const copy = new ArrayBuffer(bytes.byteLength); new Uint8Array(copy).set(bytes); return copy; })(),
        keepalive: true,
      }).catch(() => this.options.onError("Could not synchronize generated audio with the animation worker."));
    }
  }

  private playMockTone(segment: SpeechSegment) {
    const context = this.playbackContext;
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const startAt = Math.max(context.currentTime + 0.05, this.nextPlaybackTime);
    const duration = Math.min(2.5, Math.max(0.35, segment.text.length * 0.035));
    oscillator.frequency.value = 190;
    gain.gain.setValueAtTime(0.025, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration);
    this.nextPlaybackTime = startAt + duration;
    this.playbackActive++;
    this.metrics.endToEndLatencyMs = Date.now() - segment.finalizedAt;
    this.metrics.playbackBufferMs = Math.round(duration * 1000);
    oscillator.onended = () => {
      this.playbackActive = Math.max(0, this.playbackActive - 1);
      this.metrics.playbackBufferMs = 0;
      this.emitMetrics();
    };
    this.emitMetrics();
  }

  async submitText(text: string) {
    if (!text.trim()) return;
    this.enqueueSpeech({ sequence: ++this.sequence, text, finalizedAt: Date.now() });
  }

  mute(muted: boolean) {
    const track = this.mic?.getAudioTracks()[0];
    if (track) track.enabled = !muted;
    this.metrics.microphone = muted ? "muted" : "on";
    this.emitMetrics();
  }

  private emitMetrics() {
    this.metrics.network = navigator.onLine ? (this.metrics.transcription === "reconnecting" ? "reconnecting" : "good") : "offline";
    this.options.onMetrics({ ...this.metrics });
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    window.removeEventListener("offline", this.onOffline);
    window.removeEventListener("online", this.onOnline);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.activeTtsController?.abort();
    this.socket?.close(1000);
    this.captureNode?.disconnect();
    this.mic?.getTracks().forEach((track) => track.stop());
    await Promise.all([
      this.captureContext?.close().catch(() => undefined),
      this.playbackContext?.close().catch(() => undefined),
    ]);
    this.metrics.microphone = "disconnected";
    this.metrics.transcription = "ended";
    this.metrics.generation = "idle";
    this.options.onState("ended");
    this.emitMetrics();
  }
}
