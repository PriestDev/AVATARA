class Capture extends AudioWorkletProcessor {
  constructor(o) { super(); this.n = o.processorOptions.chunk; this.buf = new Float32Array(this.n); this.i = 0; }
  process(inputs) {
    const ch = inputs[0][0]; if (!ch) return true;
    for (let k = 0; k < ch.length; k++) {
      this.buf[this.i++] = ch[k];
      if (this.i === this.n) {
        const out = new Int16Array(this.n);
        for (let j = 0; j < this.n; j++) { const s = Math.max(-1, Math.min(1, this.buf[j])); out[j] = s < 0 ? s * 32768 : s * 32767; }
        this.port.postMessage(out.buffer, [out.buffer]); this.i = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
