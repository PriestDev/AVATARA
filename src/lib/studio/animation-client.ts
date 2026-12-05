const RATE = 16000;
const CHUNK = 1600;
const MAX_PENDING = 20;

export class AnimationMicClient {
  private stream?: MediaStream;
  private context?: AudioContext;
  private node?: AudioWorkletNode;
  private sequence = 0;
  private pending = 0;
  private stopped = false;

  constructor(
    private readonly sessionId: string,
    private readonly onError: (message: string) => void,
  ) {}

  async start(deviceId?: string) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.context = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" });
    await this.context.audioWorklet.addModule("/worklets/capture.js");
    const node = new AudioWorkletNode(this.context, "capture", {
      processorOptions: { chunk: CHUNK },
    });
    const silence = this.context.createGain();
    silence.gain.value = 0;
    this.context.createMediaStreamSource(this.stream).connect(node);
    node.connect(silence).connect(this.context.destination);
    node.port.onmessage = (event: MessageEvent<ArrayBuffer>) => this.forward(event.data);
    this.node = node;
  }

  private forward(pcm: ArrayBuffer) {
    if (this.stopped || this.pending >= MAX_PENDING) {
      if (!this.stopped) this.onError("Animation input buffer is full; microphone audio was dropped.");
      return;
    }
    this.pending++;
    const sequence = ++this.sequence;
    const playbackAt = Math.round(performance.timeOrigin + performance.now());
    void fetch("/api/studio/animation/audio", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Studio-Session-Id": this.sessionId,
        "X-Audio-Sequence": String(sequence),
        "X-Playback-At": String(playbackAt),
      },
      body: pcm,
    }).then((response) => {
      if (!response.ok) this.onError("Could not send microphone audio to the animation worker.");
    }).catch(() => this.onError("Could not send microphone audio to the animation worker."))
      .finally(() => { this.pending = Math.max(0, this.pending - 1); });
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    await this.context?.close().catch(() => undefined);
  }
}
