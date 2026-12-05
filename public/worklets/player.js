// Jitter buffer: start at ~100 ms buffered, cap at ~400 ms (drop oldest), fade around underruns.
class Player extends AudioWorkletProcessor {
  constructor() {
    super(); this.q = []; this.len = 0; this.cur = null; this.pos = 0; this.started = false; this.gain = 0; this.under = 0; this.tick = 0;
    this.start = sampleRate * 0.1; this.max = sampleRate * 0.4;
    this.port.onmessage = (e) => { this.q.push(e.data); this.len += e.data.length; while (this.len > this.max && this.q.length > 1) this.len -= this.q.shift().length; };
  }
  process(_, outputs) {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      if (!this.started && this.len >= this.start) this.started = true;
      let v = 0;
      if (this.started) {
        if (!this.cur || this.pos >= this.cur.length) { this.cur = this.q.shift() || null; this.pos = 0; if (this.cur) this.len -= this.cur.length; }
        if (this.cur) v = this.cur[this.pos++]; else { this.started = false; this.under++; }
      }
      this.gain += ((this.started ? 1 : 0) - this.gain) * 0.01; out[i] = v * this.gain;
    }
    if (++this.tick % 40 === 0) this.port.postMessage({ bufferMs: Math.round((this.len / sampleRate) * 1000), underruns: this.under });
    return true;
  }
}
registerProcessor("player", Player);
