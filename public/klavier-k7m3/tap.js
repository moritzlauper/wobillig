// Audio worklet: passes the input on in blocks, one channel or the loudest, with a level per channel.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.halve = sampleRate > 50000; this.out = new Float32Array(1024); this.fill = 0;
    this.levels = []; this.slow = []; this.pick = 'auto'; this.carry = null;
    this.port.onmessage = e => { this.pick = e.data; };
  }
  process([input]) {
    if (!input.length) return true;
    input.forEach((ch, c) => {
      let top = 0;
      for (const v of ch) { const a = Math.abs(v); if (a > top) top = a; }
      this.levels[c] = Math.max(top, this.levels[c] || 0);
      this.slow[c] = Math.max(top, (this.slow[c] || 0) * 0.9995);
    });
    const auto = this.slow.indexOf(Math.max(...this.slow.slice(0, input.length)));
    const ch = input[this.pick === 'auto' ? Math.max(0, auto) : Math.min(this.pick, input.length - 1)];
    for (let i = 0; i < ch.length; i++) {
      let v = ch[i];
      if (this.halve) { if (this.carry === null) { this.carry = v; continue; } v = (v + this.carry) / 2; this.carry = null; }
      this.out[this.fill++] = v;
      if (this.fill === 1024) {
        this.port.postMessage({ block: this.out.slice(), at: currentTime + (i + 1) / sampleRate, levels: this.levels.slice(0, input.length) });
        this.fill = 0; this.levels = this.levels.map(() => 0);
      }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
