import type { VoiceEvents, VoiceState } from "@/lib/studio/voice-client";

const PROTOCOL = "avatara.voice.v1";
const CHUNK_MS = 120;
const MAX_BUFFERED_BYTES = 48_000;

type Ticket = {
  token: string;
  wsUrl: string;
  protocol: string;
  voiceId: string;
  simulated: boolean;
};

export class PythonVoiceClient {
  muted = false;
  avgRtt = 0;
  private ws?: WebSocket;
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private capture?: AudioWorkletNode;
  private player?: AudioWorkletNode;
  private stopped = false;
  private ready = false;
  private retries = 0;
  private nextSequence = 0;
  private nextOutputSequence = 0;
  private lastAudio = 0;
  private timer?: ReturnType<typeof setInterval>;
  private profileId = "";
  private sessionId = "";
  private serverMs = 0;
  private simulated = true;
  private state: VoiceState = "idle";
  private bufferStats = { bufferMs: 0, underruns: 0 };
  private sentAt = new Map<number, number>();

  constructor(private events: VoiceEvents) {}

  private setState(state: VoiceState) {
    if (this.state !== state) {
      this.state = state;
      this.events.onState(state);
    }
  }

  async start(micId: string | undefined, profileId: string, sessionId: string) {
    this.profileId = profileId;
    this.sessionId = sessionId;
    this.stopped = false;
    this.setState("connecting");
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: micId ? { exact: micId } : undefined,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const track = this.stream.getAudioTracks()[0];
    if (!track) throw new Error("No microphone audio track was provided.");
    track.onended = () => {
      this.events.onError("Microphone disconnected.");
      void this.stop();
    };

    this.ctx = new AudioContext({ sampleRate: 48_000, latencyHint: "interactive" });
    await this.ctx.audioWorklet.addModule("/worklets/capture.js");
    await this.ctx.audioWorklet.addModule("/worklets/player.js");
    const chunkSamples = Math.round(this.ctx.sampleRate * CHUNK_MS / 1000);
    this.capture = new AudioWorkletNode(this.ctx, "capture", {
      processorOptions: { chunk: chunkSamples },
    });
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    this.ctx.createMediaStreamSource(this.stream).connect(this.capture);
    this.capture.connect(silent).connect(this.ctx.destination);
    this.capture.port.onmessage = (event) => this.send(event.data as ArrayBuffer);

    this.player = new AudioWorkletNode(this.ctx, "player", {
      numberOfInputs: 0,
      outputChannelCount: [1],
    });
    this.player.connect(this.ctx.destination);
    this.player.port.onmessage = (event) => {
      this.bufferStats = event.data as typeof this.bufferStats;
      this.emitStats();
    };
    this.timer = setInterval(() => {
      if (this.state === "converting" && Date.now() - this.lastAudio > 600) this.setState("ready");
    }, 200);
    await this.connect();
  }

  private async connect() {
    if (this.stopped) return;
    this.ready = false;
    this.setState(this.retries ? "reconnecting" : "connecting");
    let retryable = true;
    try {
      const response = await fetch("/api/voice/engine-ticket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studioSessionId: this.sessionId, voiceId: this.profileId }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        retryable = response.status >= 500;
        throw new Error((data as { error?: string }).error ?? "Could not authorize the voice session.");
      }
      const ticket = data as Ticket;
      if (!ticket.token || !ticket.wsUrl || ticket.protocol !== PROTOCOL) {
        throw new Error("The Python AI engine returned an invalid session ticket.");
      }
      this.openSocket(ticket);
    } catch (error) {
      if (this.stopped) return;
      if (retryable && ++this.retries <= 3) {
        this.setState("reconnecting");
        setTimeout(() => void this.connect(), 500 * this.retries);
        return;
      }
      const message = error instanceof Error ? error.message : "Could not connect to the Python AI engine.";
      this.events.onError(message);
      this.setState("error");
    }
  }

  private openSocket(ticket: Ticket) {
    const ws = (this.ws = new WebSocket(ticket.wsUrl, [PROTOCOL, `bearer.${ticket.token}`]));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      if (this.stopped) return ws.close(1000);
      this.nextSequence = 0;
      this.nextOutputSequence = 0;
      this.sentAt.clear();
      this.ready = false;
      this.setState("initializing_voice");
      this.ws?.send(JSON.stringify({
        type: "start",
        sample_rate: this.ctx?.sampleRate ?? 48_000,
        channels: 1,
        format: "pcm_s16le",
        chunk_ms: CHUNK_MS,
      }));
    };
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      if (typeof event.data === "string") this.onControlMessage(event.data);
      else this.onAudio(event.data as ArrayBuffer);
    };
    ws.onerror = () => {
      if (this.ws === ws) this.events.onError("The Python AI engine connection failed.");
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ready = false;
      if (this.stopped) return;
      if ([4400, 4401, 4404, 4409].includes(event.code)) {
        this.events.onError(event.reason || "The Python AI engine rejected the session.");
        this.setState("error");
        return;
      }
      if (++this.retries > 3) {
        this.events.onError("The Python AI engine connection was lost.");
        this.setState("error");
        return;
      }
      this.setState("reconnecting");
      setTimeout(() => void this.connect(), 500 * this.retries);
    };
  }

  private onControlMessage(raw: string) {
    let message: {
      type?: string;
      provider?: string;
      simulated?: boolean;
      processing_ms?: number;
      sequence?: number;
      message?: string;
      error?: string;
    };
    try {
      message = JSON.parse(raw);
    } catch {
      this.events.onError("The Python AI engine sent an invalid control message.");
      return;
    }
    if (message.type === "ready") {
      this.ready = true;
      this.retries = 0;
      this.simulated = Boolean(message.simulated);
      this.events.onVoices([this.profileId], this.profileId);
      this.events.onMode?.({
        provider: message.provider ?? "python-engine",
        simulated: this.simulated,
        message: message.message ?? "",
      });
      this.setState("ready");
    } else if (message.type === "stats" && typeof message.sequence === "number") {
      const sent = this.sentAt.get(message.sequence);
      if (sent !== undefined) {
        const rtt = performance.now() - sent;
        this.avgRtt = this.avgRtt ? this.avgRtt * 0.9 + rtt * 0.1 : rtt;
        this.sentAt.delete(message.sequence);
      }
      this.serverMs = message.processing_ms ?? 0;
      this.emitStats();
    } else if (message.type === "error") {
      this.events.onError(message.message ?? message.error ?? "The Python AI engine reported an error.");
      this.ready = false;
      this.setState("error");
      this.ws?.close(4400, "Engine protocol error");
    }
  }

  private send(pcm: ArrayBuffer) {
    const ws = this.ws;
    if (!this.ready || this.muted || ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return;
    const sequence = this.nextSequence;
    const frame = new ArrayBuffer(4 + pcm.byteLength);
    new DataView(frame).setUint32(0, sequence, false);
    new Uint8Array(frame, 4).set(new Uint8Array(pcm));
    this.sentAt.set(sequence, performance.now());
    while (this.sentAt.size > 64) {
      const oldest = this.sentAt.keys().next().value;
      if (oldest === undefined) break;
      this.sentAt.delete(oldest);
    }
    ws.send(frame);
    this.nextSequence = (sequence + 1) >>> 0;
  }

  private onAudio(frame: ArrayBuffer) {
    if (frame.byteLength < 4 || frame.byteLength % 2 !== 0) {
      this.events.onError("The Python AI engine sent an invalid audio frame.");
      return;
    }
    const view = new DataView(frame);
    const sequence = view.getUint32(0, false);
    if (sequence !== this.nextOutputSequence) {
      this.events.onError("The Python AI engine returned audio out of order.");
      this.ws?.close(4400, "Audio output sequence mismatch");
      return;
    }
    this.nextOutputSequence = (sequence + 1) >>> 0;
    const pcm = new Int16Array(frame.slice(4));
    const floats = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) floats[i] = pcm[i] / 32768;
    this.player?.port.postMessage(floats, [floats.buffer]);
    this.lastAudio = Date.now();
    this.setState("converting");
    this.emitStats();
  }

  private emitStats() {
    this.events.onStats({
      rttMs: Math.round(this.avgRtt),
      serverMs: Math.round(this.serverMs),
      ...this.bufferStats,
    });
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.ready = false;
    clearInterval(this.timer);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "stop" }));
      this.ws.close(1000, "Session ended");
    } else {
      this.ws?.close();
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    await this.ctx?.close().catch(() => null);
    this.setState("ended");
  }

  get isSimulated() {
    return this.simulated;
  }
}
