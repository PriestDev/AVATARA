// Browser client for Resemble Live VC (API 2.0.0). Mic -> 48 kHz mono int16 120 ms chunks -> WS -> converted PCM -> jitter-buffered playback.
// The raw mic is never routed to the speakers; only converted audio plays.
export type VoiceState = "idle" | "connecting" | "initializing_voice" | "ready" | "converting" | "reconnecting" | "ended" | "error";
export interface VoiceEvents {
  onState(s: VoiceState): void; onError(m: string): void; onVoices(voices: string[], current: string): void;
  onStats(s: { rttMs: number; serverMs: number; bufferMs: number; underruns: number }): void;
  onMode?(mode: { provider: string; simulated: boolean; message: string }): void;
}
const CHUNK = 5760, SR = 48000;
export class LiveVoiceClient {
  muted = false; avgRtt = 0;
  private ws?: WebSocket; private ctx?: AudioContext; private stream?: MediaStream; private player?: AudioWorkletNode;
  private mockTimer?: ReturnType<typeof setInterval>;
  private ready = false; private streamStarted = false; private stopped = false; private retries = 0; private lastAudio = 0; private timer?: ReturnType<typeof setInterval>;
  private voice = ""; private serverMs = 0; private buf = { bufferMs: 0, underruns: 0 }; private state: VoiceState = "idle";
  constructor(private ev: VoiceEvents) {}
  private set(s: VoiceState) { if (this.state !== s) { this.state = s; this.ev.onState(s); } }

  async start(micId: string | undefined, voice: string) {
    this.voice = voice; this.set("connecting");
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: micId ? { exact: micId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    this.stream.getAudioTracks()[0].onended = () => { this.ev.onError("Microphone disconnected."); void this.stop(); };
    const ctx = (this.ctx = new AudioContext({ sampleRate: SR, latencyHint: "interactive" }));
    await ctx.audioWorklet.addModule("/worklets/capture.js"); await ctx.audioWorklet.addModule("/worklets/player.js");
    const cap = new AudioWorkletNode(ctx, "capture", { processorOptions: { chunk: CHUNK } });
    const silent = ctx.createGain(); silent.gain.value = 0; // keeps the capture node pulled without playing the mic
    ctx.createMediaStreamSource(this.stream).connect(cap); cap.connect(silent).connect(ctx.destination);
    cap.port.onmessage = (e) => this.send(e.data as ArrayBuffer);
    this.player = new AudioWorkletNode(ctx, "player", { numberOfInputs: 0, outputChannelCount: [1] }); this.player.connect(ctx.destination);
    this.player.port.onmessage = (e) => { this.buf = e.data; this.emit(); };
    this.timer = setInterval(() => { if (this.state === "converting" && Date.now() - this.lastAudio > 600) this.set("ready"); }, 200);
    await this.connect();
  }
  private async connect() {
    const r = await fetch("/api/voice/ticket", { method: "POST" }); const d = await r.json().catch(() => ({}));
    if (!r.ok) { this.ev.onError((d as { error?: string }).error ?? "Could not get a voice ticket."); this.set("error"); return; }
    if ((d as { provider?: string }).provider === "mock") {
      const voices = (d as { voices?: string[] }).voices ?? ["mock-simulated"];
      const current = (d as { currentVoice?: string }).currentVoice ?? voices[0];
      this.voice = current;
      this.ev.onVoices(voices, current);
      this.ready = true;
      this.retries = 0;
      this.set("ready");
      this.mockTimer = setInterval(() => {
        if (this.stopped || this.muted || !this.ready || this.stream?.getAudioTracks()[0]?.muted) return;
        const pcm = new Float32Array(CHUNK);
        const t = Date.now() / 1000;
        for (let i = 0; i < pcm.length; i++) {
          const envelope = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t));
          pcm[i] = Math.sin(2 * Math.PI * (180 + 30 * Math.sin(2 * Math.PI * 3 * t)) * i / SR) * 0.035 * envelope;
        }
        this.player?.port.postMessage(pcm, [pcm.buffer]);
        this.lastAudio = Date.now();
        this.set("converting");
      }, 120);
      return;
    }
    const wsUrl = (d as { wsUrl?: string }).wsUrl;
    if (!wsUrl) { this.ev.onError("The voice provider did not return a WebSocket URL."); this.set("error"); return; }
    this.ready = false; this.streamStarted = false;
    const ws = (this.ws = new WebSocket(wsUrl)); ws.binaryType = "arraybuffer";
    ws.onmessage = (e) => (typeof e.data === "string" ? this.json(JSON.parse(e.data)) : this.audio(e.data as ArrayBuffer));
    ws.onclose = (e) => {
      this.ready = false; if (this.stopped) return;
      if (e.code === 4029) { this.ev.onError("Resemble has no free conversion slot. Try again shortly."); return this.set("error"); }
      if (e.code === 4003 || e.code === 4426) { this.ev.onError(e.code === 4003 ? "Voice ticket rejected." : "Unsupported Resemble API version."); return this.set("error"); }
      if (++this.retries > 3) { this.ev.onError("Voice connection lost."); return this.set("error"); }
      this.set("reconnecting"); setTimeout(() => !this.stopped && void this.connect(), 1000 * this.retries);
    };
  }
  private tx(type: string, data?: object) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(data ? { type, data } : { type })); }
  private json(m: { type: string; data: any }) {
    switch (m.type) {
      case "session": { const v: string[] = m.data.capabilities.voices ?? [], cur: string = m.data.capabilities.current_voice;
        if (this.voice && !v.includes(this.voice)) this.voice = cur; if (!this.voice) this.voice = cur; this.ev.onVoices(v, this.voice); this.set("initializing_voice");
        this.tx("update_settings", { voice: this.voice, chunk_samples: CHUNK, client_input_sr: SR, extra_convert_size: 32784, output_sample_rate: SR, vad: 2 }); break; }
      case "model_switching": this.ready = false; this.set("initializing_voice"); break;
      case "settings_updated": if (!this.streamStarted) { this.streamStarted = true; this.tx("stream_start", { chunk_samples: CHUNK, extra_convert_size: 32784 }); } break;
      case "model_ready": if (this.streamStarted) { this.ready = true; this.set("ready"); } break;
      case "warmup_complete": this.ready = true; this.retries = 0; this.set("ready"); break;
      case "error": this.ev.onError(`${m.data.code}: ${m.data.message}`); break;
    }
  }
  private send(pcm: ArrayBuffer) {
    if (!this.ready || this.muted || this.ws?.readyState !== 1) return;
    const out = new ArrayBuffer(8 + pcm.byteLength); new DataView(out).setFloat64(0, Date.now(), true); new Uint8Array(out, 8).set(new Uint8Array(pcm)); this.ws.send(out);
  }
  private audio(b: ArrayBuffer) {
    const dv = new DataView(b), n = dv.getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)));
    const pcm = new Int16Array(b.slice(4 + n)), f = new Float32Array(pcm.length); for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768;
    this.player?.port.postMessage(f, [f.buffer]); this.lastAudio = Date.now(); this.set("converting");
    const rtt = Date.now() - h.data.timestamp; this.avgRtt = this.avgRtt ? this.avgRtt * 0.9 + rtt * 0.1 : rtt; this.serverMs = h.data.latency?.total ?? 0;
  }
  private emit() { this.ev.onStats({ rttMs: Math.round(this.avgRtt), serverMs: Math.round(this.serverMs), ...this.buf }); }
  setVoice(v: string) { this.voice = v; this.tx("update_settings", { voice: v }); }
  async stop() {
    if (this.stopped) return; this.stopped = true; clearInterval(this.timer); clearInterval(this.mockTimer); this.tx("stream_stop"); this.ws?.close(1000);
    this.stream?.getTracks().forEach((t) => t.stop()); await this.ctx?.close().catch(() => null); this.set("ended");
  }
}
