// Sound: a small synthesiser for the player's notes and the backing, drums, and the clock everything is scheduled on.
import { midiHz } from './detect.js';

export class Audio {
  constructor() { this.ctx = null; this.sound = 'epiano'; this.playUser = true; this.voices = new Map(); this.level = 0.8; }
  async start() {
    if (!this.ctx) {
      const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -10; limit.ratio.value = 6; limit.attack.value = 0.004; limit.release.value = 0.18;
      this.master = ctx.createGain(); this.master.gain.value = this.level;
      this.master.connect(limit).connect(ctx.destination);
      this.dry = this.gain(1, this.master); this.back = this.gain(0.8, this.master);
      // A short, dark room.
      const len = ctx.sampleRate * 1.4 | 0, room = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = room.getChannelData(c); let low = 0; for (let i = 0; i < len; i++) { low += ((Math.random() * 2 - 1) - low) * 0.25; d[i] = low * (1 - i / len) ** 3; } }
      const verb = ctx.createConvolver(); verb.buffer = room;
      this.wet = this.gain(0.35, null); this.wet.connect(verb).connect(this.master);
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), n = noise.getChannelData(0);
      for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
      this.noise = noise;
    }
    if (this.ctx.state !== 'running') { await this.ctx.resume(); this.shift = undefined; }
    return this.ctx;
  }
  get now() { return this.ctx?.currentTime ?? 0; }
  setLevel(v) { this.level = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.now, 0.02); }
  gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }

  // Audio time → performance.now(). currentTime moves in steps of a whole buffer, so the offset between the
  // clocks is taken from the freshest reading seen lately instead of from any single one.
  sync() {
    const seen = performance.now() / 1000 - this.ctx.currentTime;
    if (this.shift === undefined || seen > this.shift + 0.25) this.shift = seen; else this.shift = Math.min(this.shift + 2e-6, seen);
  }
  // heard: when the listener hears it, not when it is computed.
  toPerf(t, heard = true) {
    this.sync();
    return (this.shift + t + (heard ? this.ctx.outputLatency || this.ctx.baseLatency || 0 : 0)) * 1000;
  }

  // ── instruments ───────────────────────────────────────────────────────────
  // Returns stop(time). kind: epiano, warm, band, glas, orgel, bass, pad
  tone(kind, midi, at, vel = 0.7, dur = null, out = this.dry) {
    const { ctx } = this, f = midiHz(midi), g = ctx.createGain(), all = [];
    const osc = (type, freq, to, amount = 1, detune = 0) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
      const v = this.gain(amount, to); o.connect(v); o.start(at); all.push(o); return { o, v };
    };
    const env = (peak, attack, sustain, decay) => { g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(peak, at + attack); g.gain.setTargetAtTime(peak * sustain, at + attack, decay); };
    let release = 0.12, target = g;
    const filter = (hz, q = 0.7) => { const l = ctx.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = hz; l.Q.value = q; l.connect(g); return l; };
    if (kind === 'epiano' || kind === 'band') {
      const body = osc('sine', f, g, 1), depth = f * (0.5 + vel * 1.5);
      const mod = osc('sine', f, null, depth); mod.v.gain.setTargetAtTime(depth * 0.15, at, 0.35); mod.v.connect(body.o.frequency);
      const tine = osc('sine', f * 14, g, 0.07 * vel); tine.v.gain.setTargetAtTime(0.0001, at + 0.01, 0.05);
      env(0.26 * vel, 0.004, 0.12, 1.1 - Math.min(0.7, midi / 160));
      if (kind === 'band') { // worn tape: slow pitch drift, dull top
        const lfo = osc('sine', 0.7 + Math.random() * 0.3, null, 9); lfo.v.connect(body.o.detune); osc('triangle', f, g, 0.35, -9);
      }
    } else if (kind === 'warm' || kind === 'pad') {
      target = filter(kind === 'pad' ? 700 + vel * 500 : 900 + vel * 1800, 0.8);
      osc('sawtooth', f, target, 0.5, -7); osc('sawtooth', f, target, 0.5, 7); osc('triangle', f / 2, target, 0.4);
      env(0.17 * vel, kind === 'pad' ? 0.18 : 0.02, 0.75, 0.6); release = kind === 'pad' ? 0.35 : 0.2;
    } else if (kind === 'glas') {
      osc('sine', f, g, 1); const o = osc('sine', f * 3.01, g, 0.35); o.v.gain.setTargetAtTime(0.0001, at, 0.25); osc('sine', f * 5.4, g, 0.1).v.gain.setTargetAtTime(0.0001, at, 0.08);
      env(0.24 * vel, 0.003, 0.05, 0.9); release = 0.4;
    } else if (kind === 'orgel') {
      [[1, 0.7], [2, 0.5], [3, 0.25], [0.5, 0.4]].forEach(([h, a]) => osc('sine', f * h, g, a)); env(0.13 * vel, 0.006, 0.95, 0.4); release = 0.05;
    } else if (kind === 'bass') {
      target = filter(420, 1); osc('triangle', f, target, 1); osc('sine', f, target, 0.6); env(0.42 * vel, 0.008, 0.5, 0.5); release = 0.08;
    }
    g.connect(out); if (kind !== 'bass') g.connect(this.wet);
    let ended = false;
    const stop = when => {
      if (ended) return; ended = true;
      const t = Math.max(when, at + 0.02);
      g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, release / 3);
      all.forEach(o => { try { o.stop(t + release * 2 + 0.05); } catch { /* already stopped */ } });
      all[0].onended = () => g.disconnect();
    };
    if (dur !== null) stop(at + dur);
    return stop;
  }
  drum(kind, at, vel = 1) {
    const { ctx } = this, g = this.gain(0, this.back);
    const hiss = (type, hz, amp, decay, q = 0.8) => {
      const s = ctx.createBufferSource(), l = ctx.createBiquadFilter(), v = this.gain(0, this.back);
      s.buffer = this.noise; l.type = type; l.frequency.value = hz; l.Q.value = q; s.connect(l).connect(v);
      v.gain.setValueAtTime(amp * vel, at); v.gain.exponentialRampToValueAtTime(0.0001, at + decay); s.start(at, Math.random() * 0.5); s.stop(at + decay + 0.02);
      s.onended = () => v.disconnect();
    };
    const thump = (from, to, sweep, amp, decay) => {
      const o = ctx.createOscillator(); o.connect(g); o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + sweep);
      g.gain.setValueAtTime(amp * vel, at); g.gain.exponentialRampToValueAtTime(0.0001, at + decay); o.start(at); o.stop(at + decay + 0.02); o.onended = () => g.disconnect();
    };
    if (kind === 'k') thump(130, 46, 0.09, 0.8, 0.28);
    if (kind === 's') { thump(210, 150, 0.05, 0.22, 0.12); hiss('bandpass', 1900, 0.5, 0.16, 0.6); }
    if (kind === 'r') { thump(820, 700, 0.01, 0.2, 0.035); hiss('bandpass', 2600, 0.3, 0.03, 2); }
    if (kind === 'h') hiss('highpass', 7500, 0.13, 0.045);
    if (kind === 'click') hiss('bandpass', 5200, 0.5, 0.025, 3);
    if (kind === 'clack') hiss('bandpass', 3400, 0.9, 0.035, 3);
  }

  // ── the player's own notes ────────────────────────────────────────────────
  user({ on, midi, vel, src }) {
    // Whoever plays through an interface or microphone already hears the instrument.
    if (src === 'audio' || !this.playUser || !this.ctx) return;
    this.voices.get(midi)?.(this.now); this.voices.delete(midi);
    if (on) this.voices.set(midi, this.tone(this.sound, midi, this.now, 0.35 + 0.65 * vel));
  }
  hush() { this.voices.forEach(stop => stop(this.now)); this.voices.clear(); }
}

// Calls step(index, time, stepSeconds) for every sixteenth, slightly ahead of time.
export class Clock {
  constructor(audio) { this.audio = audio; }
  start(bpm, step, { swing = 0.5, lead = 0.12 } = {}) {
    this.stop();
    const len = 60 / bpm / 4;
    this.len = len; this.t0 = this.audio.now + lead; this.n = 0; this.swing = swing;
    // One fixed mapping per set, so that every note is measured against the same ruler.
    this.perf0 = this.audio.toPerf(this.t0);
    const run = () => {
      this.audio.sync();
      while (this.timer && this.at(this.n) < this.audio.now + 0.18) { const i = this.n++; step(i, this.at(i), len); }
    };
    this.timer = setInterval(run, 30); run();
  }
  at(i) { return this.t0 + i * this.len + (i % 2 ? (this.swing - 0.5) * 2 * this.len : 0); }
  perf(i) { return this.perf0 + (this.at(i) - this.t0) * 1000; }
  beatOf(perf) { return (perf - this.perf0) / 1000 / this.len / 4; }
  stop() { clearInterval(this.timer); this.timer = null; }
}
