// Hears notes in an audio signal. The spectrum is explained as a mix of note templates (non-negative
// factorisation): a short window follows lines with exact onsets, a long one tells chord tones apart.
// Pure signal processing on Float32Arrays, so it runs in the page and in the tests.
export const midiHz = m => 440 * 2 ** ((m - 69) / 12);
export const hzMidi = f => 69 + 12 * Math.log2(f / 440);

// ── FFT ─────────────────────────────────────────────────────────────────────
const plans = new Map();
function plan(n) {
  if (plans.has(n)) return plans.get(n);
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), rev = new Uint32Array(n), win = new Float32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r; win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
  }
  const p = { cos, sin, rev, win, re: new Float32Array(n), im: new Float32Array(n), mag: new Float32Array(n / 2) };
  plans.set(n, p);
  return p;
}
export function spectrum(x, n = x.length) {
  const { cos, sin, rev, win, re, im, mag } = plan(n);
  const from = x.length - n;
  for (let i = 0; i < n; i++) { re[rev[i]] = x[from + i] * win[i]; im[i] = 0; }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] + im[b] * sin[k], ti = im[b] * cos[k] - re[b] * sin[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]) * 4 / n;
  return mag;
}

// ── note templates ──────────────────────────────────────────────────────────
export const LOW = 33, HIGH = 93;
const COUNT = HIGH - LOW + 1, PER = 3, TOP = 109, BINS = (TOP - LOW + 1) * PER;
// Three kinds of tone, so that a grand, a dull upright and an electric piano all find their match.
const SHAPES = [
  () => h => h ** -0.6,
  () => h => h ** -1.3,
  () => h => (h === 1 ? 1 : h === 2 ? 0.2 : 0.1 / h),
  // Below middle C the fundamental can all but vanish, depending on the string and the microphone.
  m => m < 62 && (h => (h === 1 ? 0.15 : (h - 1) ** -0.6)),
];
// Loud and quiet notes of a chord have to count alike, so levels are compressed.
const PRESS = 0.5;
const lobe = x => { const y = Math.abs(x); return y >= 2 ? 0 : y < 1e-6 ? 1 : Math.abs(y - 1) < 1e-6 ? 0.5 : Math.abs(Math.sin(Math.PI * y) / (Math.PI * y * (1 - y * y))); };

// Spectrum on a scale of three bins per semitone.
function toLog(mag, map, out) {
  for (let b = 0; b < BINS; b++) {
    const { lo, hi, at } = map[b];
    let v = 0;
    if (hi >= lo) for (let i = lo; i <= hi; i++) { if (mag[i] > v) v = mag[i]; }
    else { const j = Math.floor(at), r = at - j; v = mag[j] * (1 - r) + mag[j + 1] * r; }
    out[b] = v;
  }
  return out;
}
const models = new Map();
function model(rate, n) {
  const id = rate + ':' + n;
  if (models.has(id)) return models.get(id);
  const hz = rate / n, map = [];
  for (let b = 0; b < BINS; b++) {
    const c = LOW + (b - 1) / PER;
    map.push({ lo: Math.ceil(midiHz(c - 0.5 / PER) / hz), hi: Math.floor(midiHz(c + 0.5 / PER) / hz), at: midiHz(c) / hz });
  }
  const templates = [];
  const add = (midi, v) => {
    const sum = v.reduce((a, b) => a + b, 0), idx = [], val = [];
    v.forEach((x, b) => { if (x > sum * 0.0008) { idx.push(b); val.push(x / sum); } });
    templates.push({ midi, idx: Uint16Array.from(idx), val: Float32Array.from(val), sum });
  };
  const mag = new Float32Array(n / 2), flat = new Float32Array(BINS);
  for (let m = LOW; m <= HIGH; m++) for (const make of SHAPES) {
    const shape = make(m);
    if (!shape) continue;
    mag.fill(0);
    const f = midiHz(m);
    for (let h = 1; h <= 14 && f * h < midiHz(TOP); h++) {
      const c = f * h * (1 + 0.00025 * h * h) / hz;
      const a = shape(h);
      for (let i = Math.max(0, Math.ceil(c - 2)); i <= Math.min(mag.length - 1, c + 2); i++) mag[i] = Math.max(mag[i], (a * lobe(i - c)) ** PRESS);
    }
    const v = toLog(mag, map, flat);
    // A little width for strings that are not perfectly in tune.
    add(m, Array.from(v, (x, b) => Math.max(x, 0.35 * (v[b - 1] || 0), 0.35 * (v[b + 1] || 0))));
  }
  add(null, new Array(BINS).fill(1));
  add(null, Array.from({ length: BINS }, (_, b) => 2 ** (-b / PER / 12)));
  const made = { map, templates, n };
  models.set(id, made);
  return made;
}

// How loud each note from LOW to HIGH is in the last n samples.
export function noteLevels(x, rate, n, rounds = 40) {
  const { map, templates } = model(rate, n);
  const v = toLog(spectrum(x, n), map, new Float32Array(BINS));
  for (let b = 0; b < BINS; b++) v[b] **= PRESS;
  const total = v.reduce((a, b) => a + b, 0) || 1e-9;
  const act = new Float32Array(templates.length).fill(total / templates.length), est = new Float32Array(BINS);
  for (let r = 0; r < rounds; r++) {
    est.fill(1e-9);
    templates.forEach(({ idx, val }, k) => { const a = act[k]; if (a > 1e-8) for (let i = 0; i < idx.length; i++) est[idx[i]] += a * val[i]; });
    templates.forEach(({ idx, val }, k) => {
      if (act[k] <= 1e-8) return;
      let g = 0;
      for (let i = 0; i < idx.length; i++) g += val[i] * v[idx[i]] / est[idx[i]];
      act[k] *= g;
    });
  }
  const levels = new Float32Array(COUNT);
  templates.forEach(({ midi, sum }, k) => { if (midi !== null) levels[midi - LOW] += act[k] / sum; });
  for (let i = 0; i < COUNT; i++) levels[i] **= 1 / PRESS;
  return levels;
}

// ── chords ──────────────────────────────────────────────────────────────────
export function detectChord(x, rate, { floor = 0.0015, share = 0.16 } = {}) {
  const levels = noteLevels(x, rate, x.length >= 16384 ? 16384 : 8192, 60);
  const top = Math.max(...levels);
  const out = [];
  if (top < floor) return out;
  levels.forEach((v, i) => { if (v >= top * share) out.push({ midi: i + LOW, level: v / top }); });
  return out;
}
// A microphone never gives a clean list of notes, so a chord is checked against the task:
// every needed tone has to be there, and nothing foreign may be loud.
export function verifyChord(x, rate, task, { floor = 0.0015 } = {}) {
  const levels = noteLevels(x, rate, x.length >= 16384 ? 16384 : 8192, 60);
  const pcs = new Float32Array(12);
  let top = 0, bass = null;
  levels.forEach((v, i) => { const pc = (i + LOW) % 12; if (v > pcs[pc]) pcs[pc] = v; if (v > top) top = v; });
  if (top < floor) return { sound: false, complete: false, wrong: [], missing: task.need, pcs };
  for (let i = 0; i < levels.length; i++) if (levels[i] > top * 0.22) { bass = (i + LOW) % 12; break; }
  const missing = task.need.filter(p => pcs[p] < top * (0.045));
  const wrong = [...pcs.keys()].filter(p => !task.all.includes(p) && pcs[p] > top * (0.25));
  const bassOk = task.bass === undefined || bass === task.bass;
  return { sound: true, complete: !missing.length && !wrong.length && bassOk, wrong, missing, bassOk, pcs };
}

// ── lines ───────────────────────────────────────────────────────────────────
// Feed it the stream block by block; it reports note starts and ends.
// Times are seconds of stream time, `emit` gets { on, midi, vel, t }.
export class LineTracker {
  constructor(rate, emit, onAttack = () => {}) {
    this.rate = rate; this.emit = emit; this.onAttack = onAttack; this.attackAt = -1; this.loud = 0.0006;
    this.n = 4096; this.hop = 1024; this.slice = Math.round(rate * 0.003);
    this.buf = new Float32Array(this.n); this.fill = 0; this.count = 0;
    this.past = []; this.held = new Map(); this.flux = []; this.sliceSum = 0; this.sliceN = 0; this.before = 0; this.prev = 0;
    this.peak = 0.004; this.quiet = 0.0004;
  }
  push(block) {
    for (let i = 0; i < block.length; i++) {
      const v = block[i];
      // Differencing lifts the hammer noise above the ringing strings.
      const d = v - this.prev; this.prev = v; this.sliceSum += d * d;
      if (++this.sliceN === this.slice) {
        const e = Math.sqrt(this.sliceSum / this.slice);
        const now = (this.count + i) / this.rate, up = Math.max(0, e - this.before);
        this.flux.push({ t: now, up });
        if (this.flux.length > 80) this.flux.shift();
        this.loud = Math.max(this.loud * 0.9996, e);
        if (up > this.loud * 0.12 && up > this.before * 0.6 && now - this.attackAt > 0.12) { this.attackAt = now; this.onAttack(now - 0.003); }
        this.before = this.before * 0.6 + e * 0.4; this.sliceSum = 0; this.sliceN = 0;
      }
    }
    let at = 0;
    while (at < block.length) {
      const take = Math.min(this.hop - this.fill, block.length - at);
      this.buf.copyWithin(0, take); this.buf.set(block.subarray(at, at + take), this.n - take);
      this.fill += take; at += take;
      if (this.fill === this.hop) { this.fill = 0; this.frame((this.count + at) / this.rate); }
    }
    this.count += block.length;
  }
  frame(t) {
    const levels = noteLevels(this.buf, this.rate, this.n, 30);
    this.past.push(levels); if (this.past.length > 5) this.past.shift();
    const top = Math.max(...levels);
    this.peak = Math.max(this.peak * 0.9985, top);
    const gate = Math.max(0.002, this.peak * 0.09);
    if (this.past.length < 5) return;
    const [old, older] = [this.past[1], this.past[0]];
    const rising = [];
    levels.forEach((v, i) => {
      if (v < gate || v < top * 0.3) return;
      const was = Math.min(old[i], older[i]);
      if (v > was * 1.7 + gate * 0.4) rising.push({ midi: i + LOW, v, gain: v - was });
    });
    rising.sort((a, b) => b.gain - a.gain);
    // Low strings: when only the second and third partial speak, the note is an octave below the lower one.
    for (const r of rising) {
      const under = r.midi - 12;
      if (under < LOW || r.midi > 72 || rising.some(o => o.midi === under)) continue;
      const third = rising.find(o => o.midi === r.midi + 7);
      if ((third && levels[under - LOW] > r.v * 0.02) || levels[under - LOW] > r.v * 0.25) { r.midi = under; if (third) third.gone = true; }
    }
    for (const r of rising) {
      if (r.gone) continue;
      const since = this.held.get(r.midi);
      if (since && t - since.seen < 0.1) continue;
      // The partials of a stronger new note are not notes of their own; a neighbour is the hammer blurring the pitch.
      if (rising.some(o => o !== r && o.gain > r.gain * 0.9 && [1, 2, 12, 19, 24, 28, 31].includes(Math.abs(o.midi - r.midi)))) continue;
      // The same tone an octave away, starting at the same moment, is a partial and not a second key.
      if ([...this.held].some(([m, h]) => t - h.seen < 0.09 && m !== r.midi && (m - r.midi) % 12 === 0)) continue;
      if ([...this.held].some(([m, h]) => t - h.seen < 0.07 && Math.abs(m - r.midi) <= 2 && h.gain > r.gain * 0.8)) continue;
      this.start(r, t);
    }
    for (const [m, h] of [...this.held]) {
      const v = levels[m - LOW];
      h.max = Math.max(h.max, v);
      if (v < Math.max(gate * 0.5, h.max * 0.12)) { this.held.delete(m); this.emit({ on: false, midi: m, vel: 0, t: t - 0.05 }); }
    }
  }
  start({ midi, v, gain }, t) {
    // The window lags behind; the exact start is the steepest rise in the last tenth of a second.
    const from = t - 0.115, near = this.flux.filter(f => f.t > from && f.t < t - 0.012);
    const most = near.reduce((a, f) => (f.up > a.up ? f : a), { up: 0, t: t - 0.05 });
    const hit = near.find(f => f.t > most.t - 0.014 && f.up > most.up * 0.3) || most;
    const at = hit.t - 0.0015;
    const known = this.held.get(midi);
    // Out of silence a tone keeps growing for a while: without a second attack it is still the same key.
    if (known && at - known.at < 0.07) { known.seen = t; known.max = Math.max(known.max, v); return; }
    if (known) this.emit({ on: false, midi, vel: 0, t: at });
    this.held.set(midi, { seen: t, at, max: v, gain });
    this.emit({ on: true, midi, vel: Math.max(0.15, Math.min(1, 0.3 + 0.6 * Math.sqrt(v / this.peak))), t: at });
  }
}

// Which of the detected notes have been there long enough to be shown and judged as held.
export class ChordTracker {
  constructor(emit) { this.emit = emit; this.seen = new Map(); this.held = new Map(); }
  frame(notes, t) {
    const now = new Set(notes.map(n => n.midi));
    for (const n of notes) {
      const c = (this.seen.get(n.midi) || 0) + 1;
      this.seen.set(n.midi, c);
      if (c === 2 && !this.held.has(n.midi)) this.emit({ on: true, midi: n.midi, vel: 0.7, t: t - 0.09 });
      if (c >= 2) this.held.set(n.midi, 0);
    }
    for (const m of [...this.seen.keys()]) if (!now.has(m)) this.seen.delete(m);
    for (const [m, gone] of [...this.held]) {
      if (now.has(m)) continue;
      if (gone >= 1) { this.held.delete(m); this.emit({ on: false, midi: m, vel: 0, t }); }
      else this.held.set(m, gone + 1);
    }
  }
  clear(t) { this.frame([], t); this.frame([], t); }
}
